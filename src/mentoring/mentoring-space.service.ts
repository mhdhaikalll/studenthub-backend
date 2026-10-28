import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MentoringReviewKind,
  MentoringSessionStatus,
  MentoringWorkspaceStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { endOf } from './mentoring.time';
import {
  FINISHED_SESSION_STATUSES,
  isActiveProgram,
  progressOf,
} from './mentoring.util';
import { CreateGoalDto, UpdateGoalDto } from './dto/space.dto';
import { ReviewDto } from './dto/session.dto';
import { MentoringBadgeService } from './mentoring-badge.service';
import { MentoringChatService } from './mentoring-chat.service';

const SPACE_SELECT = {
  id: true,
  requestId: true,
  mentorId: true,
  menteeId: true,
  status: true,
  title: true,
  goalSummary: true,
  workspaceId: true,
  startedAt: true,
  endedAt: true,
  endedById: true,
  endReason: true,
  createdAt: true,
  updatedAt: true,
  mentor: { select: { id: true, fullName: true, avatarUrl: true } },
  mentee: { select: { id: true, fullName: true, avatarUrl: true } },
} satisfies Prisma.MentoringWorkspaceSelect;

const SESSION_SELECT = {
  id: true,
  title: true,
  topic: true,
  scheduledAt: true,
  durationMinutes: true,
  mode: true,
  location: true,
  status: true,
  proposedById: true,
  pendingScheduledAt: true,
  pendingProposedById: true,
} satisfies Prisma.MentoringSessionSelect;

interface Space {
  id: string;
  mentorId: string;
  menteeId: string;
  status: MentoringWorkspaceStatus;
  title: string;
}

@Injectable()
export class MentoringSpaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly badges: MentoringBadgeService,
    private readonly chat: MentoringChatService,
  ) {}

  async list(userId: string, status?: 'ACTIVE' | 'COMPLETED') {
    const spaces = await this.prisma.mentoringWorkspace.findMany({
      where: {
        OR: [{ mentorId: userId }, { menteeId: userId }],
        ...(status ? { status } : {}),
      },
      select: SPACE_SELECT,
      orderBy: { startedAt: 'desc' },
    });

    return spaces.map((space) => ({
      ...space,
      role: space.mentorId === userId ? 'MENTOR' : 'MENTEE',
    }));
  }

  async overview(spaceId: string, userId: string) {
    const space = await this.requireSpace(spaceId, userId);
    const now = new Date();

    const [goals, sessions, resources, reviews, chatWorkspaceId] =
      await Promise.all([
        this.prisma.mentoringGoal.findMany({
          where: { workspaceId: space.id },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.mentoringSession.findMany({
          where: { workspaceId: space.id },
          select: SESSION_SELECT,
          orderBy: { scheduledAt: 'asc' },
        }),
        this.resourceLinks(space.id),
        this.prisma.mentoringReview.findMany({
          where: { workspaceId: space.id },
          select: {
            id: true,
            kind: true,
            rating: true,
            comment: true,
            createdAt: true,
            authorId: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
        this.chat.ensureChat(space.id),
      ]);

    const upcoming = sessions.filter(
      (row) => row.status === 'SCHEDULED' && row.scheduledAt >= now,
    );
    const overdue = sessions.filter(
      (row) =>
        row.status === 'SCHEDULED' &&
        endOf(row.scheduledAt, row.durationMinutes) < now,
    );
    const finished = sessions.filter((row) =>
      FINISHED_SESSION_STATUSES.includes(row.status),
    );

    return {
      ...space,
      role: space.mentorId === userId ? 'MENTOR' : 'MENTEE',
      chatWorkspaceId,
      goals,
      progress: progressOf(goals),
      nextSession: upcoming[0] ?? null,
      pendingSessions: sessions.filter((row) => row.status === 'PROPOSED'),
      overdueSessions: overdue.slice(0, 5),
      pastSessions: finished.slice(-5).reverse(),
      resources,
      reviews,
    };
  }

  async end(spaceId: string, userId: string, reason: string) {
    const space = await this.requireSpace(spaceId, userId);
    if (space.status !== MentoringWorkspaceStatus.ACTIVE) {
      throw new ConflictException('This program is already closed');
    }

    const endedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.mentoringWorkspace.updateMany({
        where: { id: space.id, status: MentoringWorkspaceStatus.ACTIVE },
        data: {
          status: MentoringWorkspaceStatus.COMPLETED,
          endedAt,
          endedById: userId,
          endReason: reason,
        },
      });
      if (!claimed.count) {
        throw new ConflictException('This program is already closed');
      }

      await tx.mentoringRequest.updateMany({
        where: { status: 'ACCEPTED', workspace: { id: space.id } },
        data: { status: 'COMPLETED', respondedAt: endedAt },
      });

      await tx.mentoringProfile.updateMany({
        where: { userId: space.mentorId },
        data: { completedMentorships: { increment: 1 } },
      });
    });

    await this.badges.evaluate(space.mentorId);
    await this.badges.evaluate(space.menteeId);
    await this.notifications.create({
      userId: space.mentorId === userId ? space.menteeId : space.mentorId,
      type: NotificationType.MENTORING_CLOSED,
      title: 'Mentoring program ended',
      message: reason,
      referenceId: space.id,
    });

    return this.summary(spaceId, userId);
  }

  async summary(spaceId: string, userId: string) {
    const space = await this.requireSpace(spaceId, userId);

    const [goals, sessions, reviews] = await Promise.all([
      this.prisma.mentoringGoal.findMany({ where: { workspaceId: space.id } }),
      this.prisma.mentoringSession.findMany({
        where: { workspaceId: space.id },
        select: { ...SESSION_SELECT, durationMinutes: true },
      }),
      this.prisma.mentoringReview.findMany({
        where: { workspaceId: space.id, kind: MentoringReviewKind.COMPLETION },
        select: {
          id: true,
          authorId: true,
          rating: true,
          comment: true,
          createdAt: true,
        },
      }),
    ]);

    const count = (status: MentoringSessionStatus) =>
      sessions.filter((row) => row.status === status).length;

    return {
      space,
      goals: {
        total: goals.length,
        achieved: goals.filter((goal) => goal.isAchieved).length,
        list: goals,
      },
      sessions: {
        proposed: count(MentoringSessionStatus.PROPOSED),
        scheduled: count(MentoringSessionStatus.SCHEDULED),
        held: count(MentoringSessionStatus.COMPLETED),
        cancelled: count(MentoringSessionStatus.CANCELLED),
        declined: count(MentoringSessionStatus.DECLINED),
        expired: count(MentoringSessionStatus.EXPIRED),
        totalMinutes: sessions
          .filter((row) => row.status === MentoringSessionStatus.COMPLETED)
          .reduce((total, row) => total + row.durationMinutes, 0),
        list: sessions,
      },
      reviews,
      closingOptions: {
        canContinue: space.status === MentoringWorkspaceStatus.ACTIVE,
        canSwitchMentor: space.status === MentoringWorkspaceStatus.COMPLETED,
        canBecomeMentor: space.status === MentoringWorkspaceStatus.COMPLETED,
      },
    };
  }

  async goals(spaceId: string, userId: string) {
    await this.requireSpace(spaceId, userId);
    return this.prisma.mentoringGoal.findMany({
      where: { workspaceId: spaceId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addGoal(spaceId: string, userId: string, dto: CreateGoalDto) {
    const space = await this.requireActiveSpace(spaceId, userId);

    const goal = await this.prisma.mentoringGoal.create({
      data: {
        workspaceId: space.id,
        title: dto.title,
        description: dto.description || null,
        target: dto.target,
      },
    });

    await this.notifyOther(space, userId, 'Goal added', dto.title);
    return goal;
  }

  // Progress is clamped to target; the first crossing stamps completion.
  async updateGoal(
    spaceId: string,
    userId: string,
    goalId: string,
    dto: UpdateGoalDto,
  ) {
    const space = await this.requireActiveSpace(spaceId, userId);
    const goal = await this.prisma.mentoringGoal.findFirst({
      where: { id: goalId, workspaceId: space.id },
    });
    if (!goal) {
      throw new NotFoundException('Goal not found');
    }

    const target = dto.target ?? goal.target;
    const progress = Math.min(dto.progress ?? goal.progress, target);
    const achieved = progress >= target;
    const firstTime = achieved && !goal.isAchieved;

    const updated = await this.prisma.mentoringGoal.update({
      where: { id: goal.id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description || null }
          : {}),
        ...(dto.target !== undefined ? { target } : {}),
        ...(dto.progress !== undefined ? { progress } : {}),
        ...(achieved ? { isAchieved: true } : {}),
        ...(firstTime ? { completedAt: new Date() } : {}),
      },
    });

    if (firstTime) {
      await this.badges.evaluate(space.menteeId);
    }
    return updated;
  }

  async removeGoal(spaceId: string, userId: string, goalId: string) {
    const space = await this.requireActiveSpace(spaceId, userId);
    const goal = await this.prisma.mentoringGoal.findFirst({
      where: { id: goalId, workspaceId: space.id },
      select: { id: true },
    });
    if (!goal) {
      throw new NotFoundException('Goal not found');
    }
    await this.prisma.mentoringGoal.delete({ where: { id: goal.id } });
  }

  async addResource(spaceId: string, userId: string, resourceId: string) {
    const space = await this.requireActiveSpace(spaceId, userId);

    const resource = await this.prisma.resource.findUnique({
      where: { id: resourceId },
      select: { id: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }

    await this.prisma.mentoringResourceLink.createMany({
      data: [{ workspaceId: space.id, resourceId, addedById: userId }],
      skipDuplicates: true,
    });
    await this.notifyOther(
      space,
      userId,
      'Resource shared',
      'A resource was shared with you',
    );
    return this.resourceLinks(space.id);
  }

  async removeResource(spaceId: string, userId: string, resourceId: string) {
    await this.requireSpace(spaceId, userId);
    await this.prisma.mentoringResourceLink.deleteMany({
      where: { workspaceId: spaceId, resourceId },
    });
    return this.resourceLinks(spaceId);
  }

  async reviews(spaceId: string, userId: string) {
    await this.requireSpace(spaceId, userId);
    return this.prisma.mentoringReview.findMany({
      where: { workspaceId: spaceId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async reviewSession(
    spaceId: string,
    sessionId: string,
    userId: string,
    dto: ReviewDto,
  ) {
    const space = await this.requireSpace(spaceId, userId);

    const session = await this.prisma.mentoringSession.findFirst({
      where: { id: sessionId, workspaceId: space.id },
      select: { id: true, status: true },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    if (session.status !== MentoringSessionStatus.COMPLETED) {
      throw new ConflictException(
        'The session must be completed before rating',
      );
    }

    return this.writeReview(
      space,
      userId,
      MentoringReviewKind.SESSION,
      session.id,
      dto,
    );
  }

  async reviewProgram(spaceId: string, userId: string, dto: ReviewDto) {
    const space = await this.requireSpace(spaceId, userId);
    if (space.status !== MentoringWorkspaceStatus.COMPLETED) {
      throw new ConflictException(
        'End the program before writing a final review',
      );
    }
    return this.writeReview(
      space,
      userId,
      MentoringReviewKind.COMPLETION,
      null,
      dto,
    );
  }

  private async writeReview(
    space: Space,
    authorId: string,
    kind: MentoringReviewKind,
    sessionId: string | null,
    dto: ReviewDto,
  ) {
    const targetId =
      space.mentorId === authorId ? space.menteeId : space.mentorId;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.mentoringReview.create({
          data: {
            workspaceId: space.id,
            sessionId: sessionId ?? undefined,
            authorId,
            targetId,
            kind,
            rating: dto.rating,
            comment: dto.comment || null,
          },
        });

        const aggregate = await tx.mentoringReview.aggregate({
          where: { targetId },
          _avg: { rating: true },
          _count: { _all: true },
        });

        await tx.mentoringProfile.updateMany({
          where: { userId: targetId },
          data: {
            ratingAvg: Math.round((aggregate._avg.rating ?? 0) * 100) / 100,
            ratingCount: aggregate._count._all,
          },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('You have already reviewed this');
      }
      throw error;
    }

    await this.badges.evaluate(targetId);
    return this.reviews(space.id, authorId);
  }

  private async resourceLinks(workspaceId: string) {
    const links = await this.prisma.mentoringResourceLink.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
    });
    if (!links.length) {
      return [];
    }

    // Resources deleted elsewhere simply disappear from the list.
    const resources = await this.prisma.resource.findMany({
      where: { id: { in: links.map((link) => link.resourceId) } },
      select: {
        id: true,
        title: true,
        fileType: true,
        fileSize: true,
        category: true,
        createdAt: true,
        uploader: { select: { id: true, fullName: true } },
      },
    });
    const byId = new Map(resources.map((row) => [row.id, row]));

    return links.flatMap((link) => {
      const resource = byId.get(link.resourceId);
      return resource
        ? [{ ...resource, addedById: link.addedById, sharedAt: link.createdAt }]
        : [];
    });
  }

  private async notifyOther(
    space: Space,
    actorId: string,
    title: string,
    message: string,
  ) {
    await this.notifications.create({
      userId: space.mentorId === actorId ? space.menteeId : space.mentorId,
      type: NotificationType.MENTORING_SESSION,
      title,
      message,
      referenceId: space.id,
    });
  }

  private async requireSpace(spaceId: string, userId: string) {
    const space = await this.prisma.mentoringWorkspace.findFirst({
      where: { id: spaceId, OR: [{ mentorId: userId }, { menteeId: userId }] },
      select: SPACE_SELECT,
    });
    if (!space) {
      throw new NotFoundException('Mentoring space not found');
    }
    return space;
  }

  private async requireActiveSpace(spaceId: string, userId: string) {
    const space = await this.requireSpace(spaceId, userId);
    if (!isActiveProgram(space.status)) {
      throw new ConflictException('This mentoring program is closed');
    }
    return space;
  }
}
