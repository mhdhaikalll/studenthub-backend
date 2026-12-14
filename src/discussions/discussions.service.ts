import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { normalizeContentTags, normalizeTag } from '../common/tags';
import { NotificationsService } from '../notifications/notifications.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { CANDIDATE_TAG_LIMIT } from '../personalization/personalization.constants';
import {
  affinityKeys,
  personalizedFeed,
} from '../personalization/personalized-feed';
import { BadgesService } from '../badges/badges.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCommentDto,
  CreateDiscussionDto,
  ListDiscussionsDto,
  UpdateCommentDto,
  UpdateDiscussionDto,
} from './dto/discussion.dto';

const EXCERPT_LENGTH = 300;
const AUTHOR_SELECT = {
  id: true,
  fullName: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

const CARD_SELECT = {
  id: true,
  title: true,
  content: true,
  category: true,
  courseCode: true,
  tags: true,
  score: true,
  commentCount: true,
  createdAt: true,
  updatedAt: true,
  authorId: true,
  author: { select: AUTHOR_SELECT },
} satisfies Prisma.DiscussionSelect;

type Card = Prisma.DiscussionGetPayload<{ select: typeof CARD_SELECT }>;

type ScoredCard = Card & { matchScore?: number };

export interface Viewer {
  id: string;
  role: string;
}

function excerpt(content: string): string {
  return content.length > EXCERPT_LENGTH
    ? `${content.slice(0, EXCERPT_LENGTH)}…`
    : content;
}

function pagination(page = 1, limit = 20) {
  return { page, limit, skip: (page - 1) * limit };
}

@Injectable()
export class DiscussionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly personalization: PersonalizationService,
    private readonly badges: BadgesService,
  ) {}

  async list(query: ListDiscussionsDto, viewer?: Viewer) {
    const { page, limit, skip } = pagination(query.page, query.limit);
    const where = this.buildWhere(query);
    const sort = query.sort ?? (viewer ? 'relevance' : 'recent');

    if (sort === 'relevance' && viewer) {
      const affinity = await this.personalization.affinityFor(viewer.id);
      if (affinity.size) {
        const tags = affinityKeys(affinity, CANDIDATE_TAG_LIMIT);
        const { items, meta } = await personalizedFeed({
          personalization: this.personalization,
          affinity,
          page,
          limit,
          sources: {
            total: () => this.prisma.discussion.count({ where }),
            matched: (take) =>
              this.prisma.discussion.findMany({
                where: { AND: [where, { tags: { hasSome: tags } }] },
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            recent: (take, excludeIds) =>
              this.prisma.discussion.findMany({
                where: excludeIds.length
                  ? { AND: [where, { id: { notIn: excludeIds } }] }
                  : where,
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            engagement: (item) =>
              Math.max(0, item.score) + 2 * Math.log(1 + item.commentCount),
          },
        });
        return this.project(items, meta, viewer);
      }
    }

    const orderBy: Prisma.DiscussionOrderByWithRelationInput[] =
      sort === 'top'
        ? [{ score: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }]
        : sort === 'discussed'
          ? [{ commentCount: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, rows] = await Promise.all([
      this.prisma.discussion.count({ where }),
      this.prisma.discussion.findMany({
        where,
        select: CARD_SELECT,
        orderBy,
        skip,
        take: limit,
      }),
    ]);

    return this.project(
      rows,
      this.personalization.fallbackMeta(page, limit, total),
      viewer,
    );
  }

  async detail(id: string, viewer?: Viewer) {
    const discussion = await this.prisma.discussion.findFirst({
      where: { id, isHidden: false },
      select: { ...CARD_SELECT },
    });
    if (!discussion) {
      throw new NotFoundException('Discussion not found');
    }

    const viewerVote = viewer ? await this.findVote(id, viewer.id) : 0;
    return { ...discussion, viewerVote, viewerHasVoted: viewerVote !== 0 };
  }

  async create(authorId: string, dto: CreateDiscussionDto) {
    const discussion = await this.prisma.discussion.create({
      data: {
        authorId,
        title: dto.title,
        content: dto.content,
        category: dto.category,
        courseCode: dto.courseCode || null,
        tags: dto.tags ? normalizeContentTags(dto.tags) : [],
      },
      select: CARD_SELECT,
    });
    return { ...discussion, viewerVote: 0, viewerHasVoted: false };
  }

  async update(id: string, actor: Viewer, dto: UpdateDiscussionDto) {
    await this.requireOwnDiscussion(id, actor);

    const data: Prisma.DiscussionUpdateInput = {
      ...dto,
      // Empty string clears; omitted leaves the column untouched.
      ...(dto.courseCode !== undefined
        ? { courseCode: dto.courseCode || null }
        : {}),
      ...(dto.tags ? { tags: normalizeContentTags(dto.tags) } : {}),
    };

    return this.prisma.discussion.update({
      where: { id },
      data,
      select: CARD_SELECT,
    });
  }

  async remove(id: string, actor: Viewer) {
    await this.requireOwnDiscussion(id, actor);
    await this.prisma.discussion.delete({ where: { id } });
    // Its votes went with it, so a badge it earned may no longer hold.
    await this.badges.evaluateContent(actor.id);
  }

  async comments(discussionId: string) {
    await this.requireVisible(discussionId);
    return this.prisma.discussionComment.findMany({
      where: { discussionId, isHidden: false },
      select: {
        id: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        authorId: true,
        author: { select: AUTHOR_SELECT },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addComment(
    discussionId: string,
    authorId: string,
    dto: CreateCommentDto,
  ) {
    const discussion = await this.requireVisible(discussionId);

    const comment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.discussionComment.create({
        data: { discussionId, authorId, content: dto.content },
        select: {
          id: true,
          content: true,
          createdAt: true,
          updatedAt: true,
          authorId: true,
          author: { select: AUTHOR_SELECT },
        },
      });
      await tx.discussion.update({
        where: { id: discussionId },
        data: { commentCount: { increment: 1 } },
      });
      return created;
    });

    if (discussion.authorId !== authorId) {
      await this.notifications.create({
        userId: discussion.authorId,
        type: NotificationType.DISCUSSION_COMMENT,
        title: 'New comment on your discussion',
        message: `Someone commented on "${discussion.title}"`,
        referenceId: discussionId,
      });
    }

    return comment;
  }

  async updateComment(
    discussionId: string,
    commentId: string,
    actor: Viewer,
    dto: UpdateCommentDto,
  ) {
    const comment = await this.requireOwnComment(
      discussionId,
      commentId,
      actor,
    );
    return this.prisma.discussionComment.update({
      where: { id: comment.id },
      data: { content: dto.content },
    });
  }

  async removeComment(discussionId: string, commentId: string, actor: Viewer) {
    const comment = await this.requireOwnComment(
      discussionId,
      commentId,
      actor,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.discussionComment.delete({ where: { id: comment.id } });
      // Only visible comments are counted, so a hidden one must not decrement.
      if (!comment.isHidden) {
        await tx.discussion.update({
          where: { id: discussionId },
          data: { commentCount: { decrement: 1 } },
        });
      }
    });
  }

  // Admin moderation: hidden content stays for history but leaves every public read.
  async moderate(id: string, isHidden: boolean) {
    const discussion = await this.prisma.discussion.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!discussion) {
      throw new NotFoundException('Discussion not found');
    }
    const updated = await this.prisma.discussion.update({
      where: { id },
      data: { isHidden },
      select: { id: true, isHidden: true, authorId: true },
    });
    // Hidden content stops counting toward badges; unhiding restores it.
    await this.badges.evaluateContent(updated.authorId);
    return { id: updated.id, isHidden: updated.isHidden };
  }

  // commentCount must keep matching GET /discussions/:id/comments, so it is recomputed.
  async moderateComment(
    discussionId: string,
    commentId: string,
    isHidden: boolean,
  ) {
    const comment = await this.prisma.discussionComment.findFirst({
      where: { id: commentId, discussionId },
      select: { id: true },
    });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.discussionComment.update({
        where: { id: commentId },
        data: { isHidden },
        select: { id: true, isHidden: true },
      });
      const visible = await tx.discussionComment.count({
        where: { discussionId, isHidden: false },
      });
      await tx.discussion.update({
        where: { id: discussionId },
        data: { commentCount: visible },
      });
      return updated;
    });
  }

  async vote(discussionId: string, userId: string, value: 1 | -1) {
    const discussion = await this.requireVisible(discussionId);

    const { score, removed } = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.discussionVote.findUnique({
        where: { discussionId_userId: { discussionId, userId } },
      });

      if (existing?.value === value) {
        await tx.discussionVote.delete({ where: { id: existing.id } });
      } else if (existing) {
        await tx.discussionVote.update({
          where: { id: existing.id },
          data: { value },
        });
      } else {
        await tx.discussionVote.create({
          data: { discussionId, userId, value },
        });
      }

      return {
        score: await this.recomputeScore(tx, discussionId),
        removed: existing?.value === value,
      };
    });

    // A vote changes affinity, so the cached profile must not outlive it.
    await this.personalization.invalidate(userId);
    await this.badges.evaluateContent(discussion.authorId);

    // Derived from the transaction, so a stale second read cannot disagree with it.
    return { score, viewerVote: removed ? 0 : value };
  }

  async unvote(discussionId: string, userId: string) {
    const discussion = await this.requireVisible(discussionId);

    const score = await this.prisma.$transaction(async (tx) => {
      await tx.discussionVote.deleteMany({ where: { discussionId, userId } });
      return this.recomputeScore(tx, discussionId);
    });

    await this.personalization.invalidate(userId);
    await this.badges.evaluateContent(discussion.authorId);

    return { score, viewerVote: 0 };
  }

  private async recomputeScore(
    tx: Prisma.TransactionClient,
    discussionId: string,
  ) {
    const votes = await tx.discussionVote.aggregate({
      where: { discussionId },
      _sum: { value: true },
    });
    const score = votes._sum.value ?? 0;
    await tx.discussion.update({
      where: { id: discussionId },
      data: { score },
    });
    return score;
  }

  private async findVote(
    discussionId: string,
    userId: string,
  ): Promise<number> {
    const vote = await this.prisma.discussionVote.findUnique({
      where: { discussionId_userId: { discussionId, userId } },
      select: { value: true },
    });
    return vote?.value ?? 0;
  }

  private buildWhere(query: ListDiscussionsDto): Prisma.DiscussionWhereInput {
    const where: Prisma.DiscussionWhereInput = { isHidden: false };

    if (query.category) where.category = query.category;
    if (query.courseCode) where.courseCode = query.courseCode;
    if (query.author) where.authorId = query.author;

    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: 'insensitive' } },
        { content: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    if (query.tag) {
      const slug = normalizeTag(query.tag);
      if (!slug) {
        throw new BadRequestException('Invalid tag');
      }
      where.tags = { has: slug };
    }

    return where;
  }

  private async project(
    rows: ScoredCard[],
    meta: object,
    viewer?: Viewer,
  ): Promise<{
    data: (ScoredCard & {
      viewerVote: number;
      viewerHasVoted: boolean;
    })[];
    meta: object;
  }> {
    const votes = viewer
      ? await this.prisma.discussionVote.findMany({
          where: {
            userId: viewer.id,
            discussionId: { in: rows.map((row) => row.id) },
          },
          select: { discussionId: true, value: true },
        })
      : [];
    const voteMap = new Map(
      votes.map((vote) => [vote.discussionId, vote.value]),
    );

    return {
      data: rows.map((row) => ({
        ...row,
        content: excerpt(row.content),
        viewerVote: voteMap.get(row.id) ?? 0,
        viewerHasVoted: voteMap.has(row.id),
      })),
      meta,
    };
  }

  private async requireVisible(id: string) {
    const discussion = await this.prisma.discussion.findFirst({
      where: { id, isHidden: false },
      select: { id: true, authorId: true, title: true },
    });
    if (!discussion) {
      throw new NotFoundException('Discussion not found');
    }
    return discussion;
  }

  private async requireOwnDiscussion(id: string, actor: Viewer): Promise<void> {
    const discussion = await this.prisma.discussion.findUnique({
      where: { id },
      select: { authorId: true },
    });
    if (!discussion) {
      throw new NotFoundException('Discussion not found');
    }
    if (discussion.authorId !== actor.id) {
      throw new ForbiddenException('Not your discussion');
    }
  }

  // Both :id and :commentId must agree, so a comment cannot be mutated via another discussion.
  private async requireOwnComment(
    discussionId: string,
    commentId: string,
    actor: Viewer,
  ) {
    const comment = await this.prisma.discussionComment.findFirst({
      where: { id: commentId, discussionId },
      select: { id: true, authorId: true, isHidden: true },
    });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    if (comment.authorId !== actor.id) {
      throw new ForbiddenException('Not your comment');
    }
    return comment;
  }
}
