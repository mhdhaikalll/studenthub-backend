import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  AFFINITY_READ_LIMIT,
  AFFINITY_TAG_LIMIT,
  RELEVANCE_CANDIDATE_WINDOW,
  SIGNAL_WEIGHTS,
} from './personalization.constants';
import { buildAffinity } from './personalization.util';
import { AffinityMap, ScorableItem, TaggedRow } from './personalization.types';

const take = AFFINITY_READ_LIMIT;

@Injectable()
export class PersonalizationService {
  private readonly logger = new Logger(PersonalizationService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Never throws: a broken affinity read must not turn a list endpoint into a 500.
  async affinityFor(userId: string): Promise<AffinityMap> {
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
      const rowsOf = (
        rows: { tags: string[]; createdAt: Date }[],
      ): TaggedRow[] =>
        rows.map((row) => ({ tags: row.tags, at: row.createdAt }));

      const upvoted: TaggedRow[] = [];
      const downvoted: TaggedRow[] = [];
      for (const vote of votes) {
        const row = {
          tags: vote.discussion.tags,
          at: vote.discussion.createdAt,
        };
        (vote.value === 1 ? upvoted : downvoted).push(row);
      }

      const affinity = buildAffinity(
        [
          {
            // One row, so the user's stated order decides the positional weight.
            rows: user?.interest.length
              ? [{ tags: user.interest, at: now }]
              : [],
            baseWeight: SIGNAL_WEIGHTS.interest,
            decayed: false,
          },
          {
            rows: rowsOf(discussions),
            baseWeight: SIGNAL_WEIGHTS.authoredDiscussion,
            decayed: true,
          },
          {
            rows: rowsOf(resources),
            baseWeight: SIGNAL_WEIGHTS.authoredResource,
            decayed: true,
          },
          { rows: upvoted, baseWeight: SIGNAL_WEIGHTS.upvote, decayed: true },
          {
            rows: downvoted,
            baseWeight: SIGNAL_WEIGHTS.downvote,
            decayed: true,
          },
          {
            rows: bookmarks.map((row) => ({
              tags: row.resource.tags,
              at: row.resource.createdAt,
            })),
            baseWeight: SIGNAL_WEIGHTS.bookmark,
            decayed: true,
          },
          {
            rows: downloads.map((row) => ({
              tags: row.resource.tags,
              at: row.resource.createdAt,
            })),
            baseWeight: SIGNAL_WEIGHTS.download,
            decayed: true,
          },
          {
            rows: memberships.map((row) => ({
              tags: row.workspace.tags,
              at: row.workspace.createdAt,
            })),
            baseWeight: SIGNAL_WEIGHTS.workspace,
            decayed: true,
          },
          {
            rows: profile
              ? [{ tags: profile.expertise, at: profile.createdAt }]
              : [],
            baseWeight: SIGNAL_WEIGHTS.expertise,
            decayed: true,
          },
        ],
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

  candidateWindow(): number {
    return RELEVANCE_CANDIDATE_WINDOW;
  }

  // Only the sliced page is returned, so per-viewer enrichment stays at `limit` rows.
  paginate<T extends ScorableItem>(
    ranked: { item: T; score: number }[],
    page: number,
    limit: number,
  ) {
    const slice = ranked.slice((page - 1) * limit, page * limit);
    return {
      items: slice.map((entry) => ({ ...entry.item, matchScore: entry.score })),
      meta: {
        page,
        limit,
        total: ranked.length,
        totalPages: Math.ceil(ranked.length / limit),
        personalized: true,
        candidateWindow: ranked.length,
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
    };
  }
}
