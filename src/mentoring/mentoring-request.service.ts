import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  MentoringRequestStatus,
  MentoringWorkspaceStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { MentoringChatService } from './mentoring-chat.service';
import {
  DECLINE_COOLDOWN_DAYS,
  MAX_PENDING_REQUESTS,
  REQUEST_TTL_DAYS,
} from './mentoring.constants';
import { DecideRequestDto, ListRequestsDto } from './dto/request.dto';
import { MentoringBadgeService } from './mentoring-badge.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const REQUEST_SELECT = {
  id: true,
  mentorId: true,
  menteeId: true,
  message: true,
  topic: true,
  courseCode: true,
  status: true,
  decisionReason: true,
  suggestedMentorId: true,
  respondedAt: true,
  expiresAt: true,
  createdAt: true,
  updatedAt: true,
  mentor: { select: { id: true, fullName: true, avatarUrl: true } },
  mentee: { select: { id: true, fullName: true, avatarUrl: true } },
  workspace: { select: { id: true, workspaceId: true, status: true } },
} satisfies Prisma.MentoringRequestSelect;

@Injectable()
export class MentoringRequestService {
  private readonly logger = new Logger(MentoringRequestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly chat: MentoringChatService,
    private readonly badges: MentoringBadgeService,
  ) {}

  async create(
    menteeId: string,
    input: {
      mentorId: string;
      message: string;
      topic?: string;
      courseCode?: string;
    },
  ) {
    if (input.mentorId === menteeId) {
      throw new BadRequestException('You cannot request yourself');
    }

    // Blocked pairs get 404 so the relationship cannot be probed.
    const blocked = await this.prisma.mentoringBlock.findFirst({
      where: {
        OR: [
          { userId: menteeId, blockedUserId: input.mentorId },
          { userId: input.mentorId, blockedUserId: menteeId },
        ],
      },
      select: { id: true },
    });
    if (blocked) {
      throw new NotFoundException('Mentor not found');
    }

    const profile = await this.prisma.mentoringProfile.findFirst({
      where: { userId: input.mentorId, isActive: true },
      select: { maxMentees: true },
    });
    if (!profile) {
      throw new NotFoundException('Mentor not found');
    }

    const [activeMentees, activeAsMentee, pendingCount, recentDecline] =
      await Promise.all([
        this.prisma.mentoringWorkspace.count({
          where: {
            mentorId: input.mentorId,
            status: MentoringWorkspaceStatus.ACTIVE,
          },
        }),
        this.prisma.mentoringWorkspace.count({
          where: { menteeId, status: MentoringWorkspaceStatus.ACTIVE },
        }),
        this.prisma.mentoringRequest.count({
          where: { menteeId, status: MentoringRequestStatus.PENDING },
        }),
        this.prisma.mentoringRequest.findFirst({
          where: {
            mentorId: input.mentorId,
            menteeId,
            status: MentoringRequestStatus.REJECTED,
            respondedAt: {
              gte: new Date(Date.now() - DECLINE_COOLDOWN_DAYS * DAY_MS),
            },
          },
          select: { id: true },
        }),
      ]);

    if (activeMentees >= profile.maxMentees) {
      throw new ConflictException('Mentor is at capacity');
    }
    if (recentDecline) {
      throw new ConflictException(
        `You declined recently; you can request this mentor again after ${DECLINE_COOLDOWN_DAYS} days`,
      );
    }
    if (pendingCount >= MAX_PENDING_REQUESTS) {
      throw new ConflictException(
        `At most ${MAX_PENDING_REQUESTS} pending requests are allowed`,
      );
    }
    if (activeAsMentee) {
      throw new ConflictException(
        'End your current mentorship before requesting another',
      );
    }

    let request: Prisma.MentoringRequestGetPayload<{
      select: typeof REQUEST_SELECT;
    }>;
    try {
      request = await this.prisma.mentoringRequest.create({
        data: {
          mentorId: input.mentorId,
          menteeId,
          message: input.message,
          topic: input.topic || null,
          courseCode: input.courseCode ? input.courseCode.toUpperCase() : null,
          expiresAt: new Date(Date.now() + REQUEST_TTL_DAYS * DAY_MS),
        },
        select: REQUEST_SELECT,
      });
    } catch (error) {
      // The partial unique index is the race-free guard against duplicate open pairs.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An open request already exists with this mentor',
        );
      }
      throw error;
    }

    await this.notifications.create({
      userId: input.mentorId,
      type: NotificationType.MENTORING_REQUEST,
      title: 'New mentoring request',
      message: 'A student asked for mentoring',
      referenceId: request.id,
    });

    return request;
  }

  async list(userId: string, query: ListRequestsDto) {
    await this.expireStale();

    const role = query.role ?? 'all';
    const where: Prisma.MentoringRequestWhereInput = {
      ...(role === 'mentor'
        ? { mentorId: userId }
        : role === 'mentee'
          ? { menteeId: userId }
          : { OR: [{ mentorId: userId }, { menteeId: userId }] }),
      ...(query.status
        ? { status: query.status as MentoringRequestStatus }
        : {}),
    };

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [total, rows] = await Promise.all([
      this.prisma.mentoringRequest.count({ where }),
      this.prisma.mentoringRequest.findMany({
        where,
        select: REQUEST_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.withRole(row, userId)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async stats(userId: string) {
    await this.expireStale();
    const [
      pendingIncoming,
      pendingOutgoing,
      activeMentorships,
      completedMentorships,
    ] = await Promise.all([
      this.prisma.mentoringRequest.count({
        where: { mentorId: userId, status: MentoringRequestStatus.PENDING },
      }),
      this.prisma.mentoringRequest.count({
        where: { menteeId: userId, status: MentoringRequestStatus.PENDING },
      }),
      this.prisma.mentoringWorkspace.count({
        where: {
          status: MentoringWorkspaceStatus.ACTIVE,
          OR: [{ mentorId: userId }, { menteeId: userId }],
        },
      }),
      this.prisma.mentoringWorkspace.count({
        where: {
          status: MentoringWorkspaceStatus.COMPLETED,
          OR: [{ mentorId: userId }, { menteeId: userId }],
        },
      }),
    ]);

    return {
      pendingIncoming,
      pendingOutgoing,
      activeMentorships,
      completedMentorships,
    };
  }

  // 404, not 403: ids must not be probeable.
  async detail(id: string, userId: string) {
    await this.expireStale();
    const request = await this.prisma.mentoringRequest.findFirst({
      where: { id, OR: [{ mentorId: userId }, { menteeId: userId }] },
      select: REQUEST_SELECT,
    });
    if (!request) {
      throw new NotFoundException('Request not found');
    }
    return this.withRole(request, userId);
  }

  async decide(id: string, userId: string, dto: DecideRequestDto) {
    const request = await this.prisma.mentoringRequest.findFirst({
      where: { id, OR: [{ mentorId: userId }, { menteeId: userId }] },
      select: {
        id: true,
        mentorId: true,
        menteeId: true,
        status: true,
        expiresAt: true,
        topic: true,
      },
    });
    if (!request) {
      throw new NotFoundException('Request not found');
    }

    if (
      request.status === MentoringRequestStatus.PENDING &&
      request.expiresAt <= new Date()
    ) {
      await this.expireOne(request.id);
      throw new ConflictException('Request has expired');
    }
    if (request.status !== MentoringRequestStatus.PENDING) {
      throw new ConflictException(`Request is already ${request.status}`);
    }

    switch (dto.action) {
      case 'ACCEPT':
        return this.accept(request, userId);
      case 'DECLINE':
        return this.decline(request, userId, dto);
      case 'CANCEL':
        return this.cancel(request, userId);
      case 'COMPLETE':
        return this.complete(request, userId);
    }
  }

  private async accept(
    request: {
      id: string;
      mentorId: string;
      menteeId: string;
      topic: string | null;
    },
    userId: string,
  ) {
    if (request.mentorId !== userId) {
      throw new ForbiddenException('Only the mentor can accept');
    }

    const now = new Date();
    const space = await this.prisma.$transaction(async (tx) => {
      // Row lock: two concurrent accepts cannot both observe a free slot.
      await tx.$queryRaw`SELECT id FROM "MentoringProfile" WHERE "userId" = ${request.mentorId} FOR UPDATE`;

      const profile = await tx.mentoringProfile.findUnique({
        where: { userId: request.mentorId },
        select: {
          maxMentees: true,
          isActive: true,
          responseCount: true,
          responseHoursTotal: true,
        },
      });
      if (!profile?.isActive) {
        throw new ConflictException('Mentor is no longer accepting requests');
      }

      const active = await tx.mentoringWorkspace.count({
        where: {
          mentorId: request.mentorId,
          status: MentoringWorkspaceStatus.ACTIVE,
        },
      });
      if (active >= profile.maxMentees) {
        throw new ConflictException('Mentor is no longer accepting requests');
      }

      const claimed = await tx.mentoringRequest.updateMany({
        where: { id: request.id, status: MentoringRequestStatus.PENDING },
        data: { status: MentoringRequestStatus.ACCEPTED, respondedAt: now },
      });
      if (!claimed.count) {
        throw new ConflictException('Request was already handled');
      }

      const responseHours =
        (now.getTime() - (await this.createdAtOf(tx, request.id))) / 3_600_000;
      await tx.mentoringProfile.update({
        where: { userId: request.mentorId },
        data: {
          responseCount: { increment: 1 },
          responseHoursTotal: { increment: Math.max(0, responseHours) },
        },
      });

      return tx.mentoringWorkspace.create({
        data: {
          requestId: request.id,
          mentorId: request.mentorId,
          menteeId: request.menteeId,
          title: request.topic ?? 'Mentoring program',
          status: MentoringWorkspaceStatus.ACTIVE,
        },
        select: { id: true },
      });
    });

    await this.chat.ensureChat(space.id);
    await this.badges.evaluate(request.mentorId);
    await this.notifications.create({
      userId: request.menteeId,
      type: NotificationType.MENTORING_DECISION,
      title: 'Mentoring request accepted',
      message: 'Your mentoring request was accepted',
      referenceId: request.id,
    });

    return this.detail(request.id, userId);
  }

  private async decline(
    request: { id: string; mentorId: string; menteeId: string },
    userId: string,
    dto: DecideRequestDto,
  ) {
    if (request.mentorId !== userId) {
      throw new ForbiddenException('Only the mentor can decline');
    }
    if (!dto.reason?.trim()) {
      throw new BadRequestException('A reason is required to decline');
    }

    if (dto.suggestedMentorId) {
      const suggestion = await this.prisma.mentoringProfile.findFirst({
        where: { userId: dto.suggestedMentorId, isActive: true },
        select: { id: true },
      });
      if (!suggestion) {
        throw new BadRequestException('Suggested mentor is not available');
      }
    }

    const claimed = await this.prisma.mentoringRequest.updateMany({
      where: { id: request.id, status: MentoringRequestStatus.PENDING },
      data: {
        status: MentoringRequestStatus.REJECTED,
        decisionReason: dto.reason,
        suggestedMentorId: dto.suggestedMentorId ?? null,
        respondedAt: new Date(),
      },
    });
    if (!claimed.count) {
      throw new ConflictException('Request was already handled');
    }

    await this.notifications.create({
      userId: request.menteeId,
      type: dto.suggestedMentorId
        ? NotificationType.MENTORING_SUGGESTION
        : NotificationType.MENTORING_DECISION,
      title: 'Mentoring request declined',
      message: dto.reason,
      referenceId: request.id,
    });

    return this.detail(request.id, userId);
  }

  private async cancel(
    request: { id: string; menteeId: string },
    userId: string,
  ) {
    if (request.menteeId !== userId) {
      throw new ForbiddenException('Only the mentee can cancel');
    }

    const claimed = await this.prisma.mentoringRequest.updateMany({
      where: { id: request.id, status: MentoringRequestStatus.PENDING },
      data: {
        status: MentoringRequestStatus.CANCELLED,
        respondedAt: new Date(),
      },
    });
    if (!claimed.count) {
      throw new ConflictException('Request was already handled');
    }

    return this.detail(request.id, userId);
  }

  // Completing a program closes the space too, releasing mentor capacity.
  private async complete(
    request: { id: string; mentorId: string },
    userId: string,
  ) {
    if (request.mentorId !== userId) {
      throw new ForbiddenException('Only the mentor can complete');
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.mentoringRequest.updateMany({
        where: { id: request.id, status: MentoringRequestStatus.ACCEPTED },
        data: {
          status: MentoringRequestStatus.COMPLETED,
          respondedAt: new Date(),
        },
      });
      if (!claimed.count) {
        throw new ConflictException(
          'Only an accepted request can be completed',
        );
      }

      await tx.mentoringWorkspace.updateMany({
        where: {
          requestId: request.id,
          status: MentoringWorkspaceStatus.ACTIVE,
        },
        data: {
          status: MentoringWorkspaceStatus.COMPLETED,
          endedAt: new Date(),
          endedById: userId,
        },
      });
    });

    return this.detail(request.id, userId);
  }

  private async createdAtOf(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.mentoringRequest.findUnique({
      where: { id },
      select: { createdAt: true },
    });
    return row?.createdAt.getTime() ?? Date.now();
  }

  private withRole<
    T extends { mentorId: string; menteeId: string; status: string },
  >(request: T, userId: string) {
    const role = request.mentorId === userId ? 'MENTOR' : 'MENTEE';
    return {
      ...request,
      role,
      canAct:
        request.status === MentoringRequestStatus.PENDING && role === 'MENTOR',
      canCancel:
        request.status === MentoringRequestStatus.PENDING && role === 'MENTEE',
    };
  }

  // Opportunistic expiry, so a missed sweep only delays the notification.
  private async expireStale() {
    const stale = await this.prisma.mentoringRequest.findMany({
      where: {
        status: MentoringRequestStatus.PENDING,
        expiresAt: { lte: new Date() },
      },
      select: { id: true, menteeId: true, mentorId: true },
      take: 100,
    });
    for (const request of stale) {
      await this.expireOne(request.id);
    }
  }

  private async expireOne(id: string) {
    const claimed = await this.prisma.mentoringRequest.updateMany({
      where: { id, status: MentoringRequestStatus.PENDING },
      data: { status: MentoringRequestStatus.EXPIRED },
    });
    if (claimed.count) {
      const request = await this.prisma.mentoringRequest.findUnique({
        where: { id },
        select: { menteeId: true },
      });
      if (request) {
        await this.notifications.create({
          userId: request.menteeId,
          type: NotificationType.MENTORING_DECISION,
          title: 'Mentoring request expired',
          message: 'Your request expired without a decision',
          referenceId: id,
        });
      }
    }
  }
}
