import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  AFFINITY_CACHE_PREFIX,
  AFFINITY_CACHE_TTL_MS,
  AFFINITY_READ_LIMIT,
  AFFINITY_TAG_LIMIT,
  RELEVANCE_CANDIDATE_WINDOW,
  SIGNAL_WEIGHTS,
} from './personalization.constants';
import { AffinityMap, ScorableItem, TaggedRow } from './personalization.types';
import { buildAffinity } from './personalization.util';

const take = AFFINITY_READ_LIMIT;

@Injectable()
export class PersonalizationService {
  private readonly logger = new Logger(PersonalizationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  // Never throws: a broken affinity read must not turn a list endpoint into a 500.
  async affinityFor(userId: string): Promise<AffinityMap> {
    const cached = await this.readCache(userId);
    if (cached) {
      return cached;
    }

    const affinity = await this.buildFor(userId);
    await this.writeCache(userId, affinity);
    return affinity;
  }

  // Called after a signal write so the next page reflects it immediately.
  async invalidate(userId: string): Promise<void> {
    if (!this.redis?.configured) {
      return;
    }
    try {
      await this.redis.client!.del(`${AFFINITY_CACHE_PREFIX}${userId}`);
    } catch (error) {
      this.logger.warn(
        `Affinity cache invalidation failed for ${userId}: ${(error as Error).message}`,
      );
    }
  }

  private async buildFor(userId: string): Promise<AffinityMap> {
    try {
      const [
        user,
        discussions,
        resources,
        votes,
        bookmarks,
        downloads,
        memberships,
        profile,
      ] = await this.prisma.$transaction([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { interest: true },
        }),
        this.prisma.discussion.findMany({
          where: { authorId: userId, isHidden: false },
          select: { tags: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.resource.findMany({
          where: { uploaderId: userId },
          select: { tags: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.discussionVote.findMany({
          where: { userId, value: { in: [1, -1] } },
          select: {
            value: true,
            discussion: { select: { tags: true, createdAt: true } },
          },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.resourceBookmark.findMany({
          where: { userId },
          select: { resource: { select: { tags: true, createdAt: true } } },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.resourceDownload.findMany({
          where: { userId },
          select: { resource: { select: { tags: true, createdAt: true } } },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.workspaceMember.findMany({
          where: { userId },
          select: { workspace: { select: { tags: true, createdAt: true } } },
          orderBy: { joinedAt: 'desc' },
          take,
        }),
        this.prisma.mentoringProfile.findUnique({
          where: { userId },
          select: { expertise: true, createdAt: true },
        }),
      ]);

      const now = new Date();

      const upvoted: TaggedRow[] = [];
      const downvoted: TaggedRow[] = [];
      for (const vote of votes) {
        const row = {
          tags: vote.discussion.tags,
          at: vote.discussion.createdAt,
        };
        (vote.value === 1 ? upvoted : downvoted).push(row);
      }

      const affinity = buildAffinitySignals(
        {
          user,
          discussions,
          resources,
          upvoted,
          downvoted,
          bookmarks,
          downloads,
          memberships,
          profile,
        },
        now,
      );

      return new Map([...affinity.entries()].slice(0, AFFINITY_TAG_LIMIT));
    } catch (error) {
      this.logger.warn(
        `Affinity read failed for ${userId}: ${(error as Error).message}`,
      );
      return new Map();
    }
  }

  private async readCache(userId: string): Promise<AffinityMap | null> {
    if (!this.redis?.configured) {
      return null;
    }
    try {
      const raw = await this.redis.client!.get(
        `${AFFINITY_CACHE_PREFIX}${userId}`,
      );
      if (!raw) {
        return null;
      }
      const entries = JSON.parse(raw) as [string, number][];
      return new Map(entries);
    } catch (error) {
      this.logger.warn(
        `Affinity cache read failed for ${userId}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private async writeCache(
    userId: string,
    affinity: AffinityMap,
  ): Promise<void> {
    if (!this.redis?.configured) {
      return;
    }
    try {
      await this.redis.client!.set(
        `${AFFINITY_CACHE_PREFIX}${userId}`,
        JSON.stringify([...affinity.entries()]),
        'PX',
        AFFINITY_CACHE_TTL_MS,
      );
    } catch (error) {
      this.logger.warn(
        `Affinity cache write failed for ${userId}: ${(error as Error).message}`,
      );
    }
  }

  candidateWindow(): number {
    return RELEVANCE_CANDIDATE_WINDOW;
  }

  // Tag-matched rows are fetched first so a niche interest is never crowded out
  // of the window by newer unrelated rows. Remaining slots are filled by recency.
  // `truncated` is true when the catalog holds more rows than the window scored,
  // so the caller reports that the tail is unreachable instead of implying a
  // complete ordering.
  async collectCandidates<T>(input: {
    total: number;
    window: number;
    matched: (take: number) => Promise<T[]>;
    recent: (take: number, excludeIds: string[]) => Promise<T[]>;
    idOf: (row: T) => string;
  }): Promise<{ rows: T[]; truncated: boolean }> {
    const { total, window, matched, recent, idOf } = input;

    if (total <= window) {
      return { rows: await recent(total, []), truncated: false };
    }

    const matchedRows = await matched(window);
    const remaining = window - matchedRows.length;
    const filler = remaining
      ? await recent(
          remaining,
          matchedRows.map((row) => idOf(row)),
        )
      : [];

    return { rows: [...matchedRows, ...filler], truncated: true };
  }

  // Only the sliced page is returned, so per-viewer enrichment stays at `limit` rows.
  paginate<T extends ScorableItem>(
    ranked: { item: T; score: number }[],
    page: number,
    limit: number,
    options: { total?: number; truncated?: boolean } = {},
  ) {
    const slice = ranked.slice((page - 1) * limit, page * limit);
    const total = options.total ?? ranked.length;
    return {
      items: slice.map((entry) => ({ ...entry.item, matchScore: entry.score })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        personalized: true,
        candidateWindow: ranked.length,
        truncated: options.truncated ?? false,
      },
    };
  }

  fallbackMeta(page: number, limit: number, total: number) {
    return {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      personalized: false,
      candidateWindow: 0,
      truncated: false,
    };
  }
}

interface Signals {
  user: { interest: string[] } | null;
  discussions: { tags: string[]; createdAt: Date }[];
  resources: { tags: string[]; createdAt: Date }[];
  upvoted: TaggedRow[];
  downvoted: TaggedRow[];
  bookmarks: { resource: { tags: string[]; createdAt: Date } }[];
  downloads: { resource: { tags: string[]; createdAt: Date } }[];
  memberships: { workspace: { tags: string[]; createdAt: Date } }[];
  profile: { expertise: string[]; createdAt: Date } | null;
}

function buildAffinitySignals(signals: Signals, now: Date): AffinityMap {
  const rowsOf = (rows: { tags: string[]; createdAt: Date }[]): TaggedRow[] =>
    rows.map((row) => ({ tags: row.tags, at: row.createdAt }));

  return buildAffinity(
    [
      {
        // One row, so the user's stated order decides the positional weight.
        rows: signals.user?.interest.length
          ? [{ tags: signals.user.interest, at: now }]
          : [],
        baseWeight: SIGNAL_WEIGHTS.interest,
        decayed: false,
      },
      {
        rows: rowsOf(signals.discussions),
        baseWeight: SIGNAL_WEIGHTS.authoredDiscussion,
        decayed: true,
      },
      {
        rows: rowsOf(signals.resources),
        baseWeight: SIGNAL_WEIGHTS.authoredResource,
        decayed: true,
      },
      {
        rows: signals.upvoted,
        baseWeight: SIGNAL_WEIGHTS.upvote,
        decayed: true,
      },
      {
        rows: signals.downvoted,
        baseWeight: SIGNAL_WEIGHTS.downvote,
        decayed: true,
      },
      {
        rows: signals.bookmarks.map((row) => ({
          tags: row.resource.tags,
          at: row.resource.createdAt,
        })),
        baseWeight: SIGNAL_WEIGHTS.bookmark,
        decayed: true,
      },
      {
        rows: signals.downloads.map((row) => ({
          tags: row.resource.tags,
          at: row.resource.createdAt,
        })),
        baseWeight: SIGNAL_WEIGHTS.download,
        decayed: true,
      },
      {
        rows: signals.memberships.map((row) => ({
          tags: row.workspace.tags,
          at: row.workspace.createdAt,
        })),
        baseWeight: SIGNAL_WEIGHTS.workspace,
        decayed: true,
      },
      {
        rows: signals.profile
          ? [{ tags: signals.profile.expertise, at: signals.profile.createdAt }]
          : [],
        baseWeight: SIGNAL_WEIGHTS.expertise,
        decayed: true,
      },
    ],
    now,
  );
}
