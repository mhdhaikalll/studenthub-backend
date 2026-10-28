import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const SIGNAL_LIMIT = 50;
const HALF_LIFE_DAYS = 30;
const DECAY_FLOOR = 0.25;
const MAX_AFFINITY_TAGS = 50;
const TAG_FALL_OFF = 0.25;
const CANDIDATE_WINDOW = 300;

// Lowercased, '#'-stripped, so '#web-dev' from interests matches 'web-dev' from tags.
const bare = (tag: string) => tag.replace(/^#/, '');

function decay(reference: Date, now: number): number {
  const ageDays = (now - reference.getTime()) / 86_400_000;
  return Math.max(DECAY_FLOOR, Math.pow(0.5, ageDays / HALF_LIFE_DAYS));
}

export interface Scorable {
  id: string;
  tags: string[];
  createdAt: Date;
}

@Injectable()
export class PersonalizationService {
  private readonly logger = new Logger(PersonalizationService.name);

  constructor(private readonly prisma: PrismaService) {}

  // One bounded read per signal; any failure degrades to an empty map, not an error.
  async buildAffinity(userId: string): Promise<Map<string, number>> {
    const now = Date.now();
    const take = SIGNAL_LIMIT;
    const totals = new Map<string, number>();

    const add = (tags: string[], weight: number) => {
      for (const tag of tags) {
        const slug = bare(tag);
        if (slug) {
          totals.set(slug, (totals.get(slug) ?? 0) + weight);
        }
      }
    };

    try {
      const [
        user,
        discussions,
        resources,
        upvotes,
        downvotes,
        bookmarks,
        downloads,
        memberships,
        profile,
      ] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { interest: true },
        }),
        this.prisma.discussion.findMany({
          where: { authorId: userId },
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
          where: { userId, value: 1 },
          select: { discussion: { select: { tags: true, createdAt: true } } },
          orderBy: { createdAt: 'desc' },
          take,
        }),
        this.prisma.discussionVote.findMany({
          where: { userId, value: -1 },
          select: { discussion: { select: { tags: true, createdAt: true } } },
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
          select: { expertise: true },
        }),
      ]);

      // Explicit interests never decay.
      add(user?.interest ?? [], 1);

      for (const row of discussions) add(row.tags, decay(row.createdAt, now));
      for (const row of resources) add(row.tags, decay(row.createdAt, now));
      for (const row of upvotes)
        add(row.discussion.tags, decay(row.discussion.createdAt, now));
      // A downvote is a negative signal, matching the documented signed totals.
      for (const row of downvotes)
        add(row.discussion.tags, -decay(row.discussion.createdAt, now));
      for (const row of bookmarks)
        add(row.resource.tags, decay(row.resource.createdAt, now));
      for (const row of downloads)
        add(row.resource.tags, decay(row.resource.createdAt, now));
      for (const row of memberships)
        add(row.workspace.tags, decay(row.workspace.createdAt, now));
      add(profile?.expertise ?? [], 1);
    } catch (error) {
      this.logger.warn(
        `Affinity build failed for ${userId}: ${(error as Error).message}`,
      );
      return new Map();
    }

    const positive = [...totals.entries()].filter(([, weight]) => weight > 0);
    if (!positive.length) {
      return new Map();
    }

    const strongest = Math.max(...positive.map(([, weight]) => weight));
    return new Map(
      positive
        .map(([tag, weight]) => [tag, weight / strongest] as [string, number])
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_AFFINITY_TAGS),
    );
  }

  // tagScore: positional overlap with affinity, capped at 1.
  tagScore(tags: string[], affinity: Map<string, number>): number {
    let total = 0;
    tags.forEach((tag, index) => {
      total += (affinity.get(bare(tag)) ?? 0) / (1 + TAG_FALL_OFF * index);
    });
    return Math.min(1, total);
  }

  // score = 0.85 * tagScore + 0.15 * quality; ties on createdAt desc, then id asc.
  rank<T extends Scorable>(
    items: T[],
    affinity: Map<string, number>,
    engagement: (item: T) => number,
  ): (T & { matchScore: number })[] {
    return items
      .map((item) => {
        const quality = engagement(item) / (engagement(item) + 1);
        const matchScore =
          0.85 * this.tagScore(item.tags, affinity) + 0.15 * quality;
        return { ...item, matchScore };
      })
      .sort(
        (a, b) =>
          b.matchScore - a.matchScore ||
          b.createdAt.getTime() - a.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      );
  }

  candidateWindow(): number {
    return CANDIDATE_WINDOW;
  }
}
