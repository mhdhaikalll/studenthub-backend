import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MentoringSessionEventType,
  MentoringSessionStatus,
  MentoringWorkspaceStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { MIN_LEAD_MINUTES } from './mentoring.constants';
import { endOf, localTimeOf, overlaps, weekdayOf } from './mentoring.time';
import { canRespond, canWithdraw } from './mentoring.util';
import {
  CancelSessionDto,
  CreateSessionDto,
  RespondSessionDto,
  RescheduleSessionDto,
  UpdateSessionDto,
} from './dto/session.dto';
import { MentoringBadgeService } from './mentoring-badge.service';

const SESSION_SELECT = {
  id: true,
  workspaceId: true,
  mentorId: true,
  menteeId: true,
  title: true,
  topic: true,
  scheduledAt: true,
  durationMinutes: true,
  mode: true,
  location: true,
  status: true,
  notes: true,
  completedAt: true,
  proposedById: true,
  declineReason: true,
  pendingScheduledAt: true,
  pendingDurationMinutes: true,
  pendingProposedById: true,
  pendingReason: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MentoringSessionSelect;

type Session = Prisma.MentoringSessionGetPayload<{
  select: typeof SESSION_SELECT;
}>;

interface Space {
  id: string;
  mentorId: string;
  menteeId: string;
  status: MentoringWorkspaceStatus;
}

@Injectable()
export class MentoringSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly badges: MentoringBadgeService,
  ) {}

  async create(spaceId: string, userId: string, dto: CreateSessionDto) {
    const space = await this.requireActiveSpace(spaceId, userId);
    const scheduledAt = new Date(dto.scheduledAt);
    const duration = dto.durationMinutes ?? 60;

    this.requireLeadTime(scheduledAt);
    await this.requireNoConflict(space, scheduledAt, duration);

    const isMentor = space.mentorId === userId;
    const outsideAvailability = isMentor
      ? !(await this.insideMentorSlot(space.mentorId, scheduledAt, duration))
      : false;

    if (!isMentor && !(await this.mentorHasSlots(space.mentorId))) {
      throw new ConflictException(
        'The mentor has not published availability yet',
      );
    }
    if (
      !isMentor &&
      !(await this.insideMentorSlot(space.mentorId, scheduledAt, duration))
    ) {
      throw new BadRequestException(
        'The proposed time is outside the mentor’s availability',
      );
    }

    const session = await this.prisma.$transaction(async (tx) => {
      const created = await tx.mentoringSession.create({
        data: {
          workspaceId: space.id,
          mentorId: space.mentorId,
          menteeId: space.menteeId,
          title: dto.title,
          topic: dto.topic || null,
          scheduledAt,
          durationMinutes: duration,
          mode: dto.mode,
          location: dto.location || null,
          notes: dto.notes || null,
          status: MentoringSessionStatus.PROPOSED,
          proposedById: userId,
        },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: created.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.PROPOSED,
          toScheduledAt: scheduledAt,
        },
      });
      return created;
    });

    await this.notifyOther(
      space,
      userId,
      'Session proposed',
      `"${dto.title}" was proposed`,
    );
    return {
      ...session,
      outsideAvailability,
      canRespond: false,
      canWithdraw: true,
    };
  }

  async list(
    spaceId: string,
    userId: string,
    scope: 'upcoming' | 'past' | 'pending' | 'all' = 'all',
  ) {
    const space = await this.requireSpace(spaceId, userId);
    const now = new Date();

    const where: Prisma.MentoringSessionWhereInput = { workspaceId: space.id };
    if (scope === 'upcoming') {
      where.status = MentoringSessionStatus.SCHEDULED;
      where.scheduledAt = { gte: now };
    } else if (scope === 'pending') {
      where.status = MentoringSessionStatus.PROPOSED;
    } else if (scope === 'past') {
      where.status = { in: ['COMPLETED', 'DECLINED', 'CANCELLED', 'EXPIRED'] };
    }

    const rows = await this.prisma.mentoringSession.findMany({
      where,
      select: SESSION_SELECT,
      orderBy: { scheduledAt: scope === 'past' ? 'desc' : 'asc' },
    });

    return rows.map((row) => this.view(row, userId));
  }

  async detail(spaceId: string, sessionId: string, userId: string) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const events = await this.prisma.mentoringSessionEvent.findMany({
      where: { sessionId },
      select: {
        id: true,
        type: true,
        actorId: true,
        fromScheduledAt: true,
        toScheduledAt: true,
        reason: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    return { ...this.view(session, userId), events };
  }

  async respond(
    spaceId: string,
    sessionId: string,
    userId: string,
    dto: RespondSessionDto,
  ) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const space = await this.requireActiveSpace(spaceId, userId);

    // A reschedule keeps status SCHEDULED, so the pending snapshot decides consent.
    const proposer = session.pendingScheduledAt
      ? session.pendingProposedById
      : session.proposedById;
    if (!proposer) {
      throw new ConflictException('This session has not been proposed');
    }
    if (proposer === userId) {
      throw new ForbiddenException('Only the other participant may respond');
    }

    if (dto.action === 'DECLINE') {
      if (!dto.reason?.trim()) {
        throw new BadRequestException('A reason is required to decline');
      }
      return this.decline(space, session, userId, dto.reason);
    }

    return session.pendingScheduledAt
      ? this.confirmReschedule(space, session, userId)
      : this.confirm(space, session, userId);
  }

  async reschedule(
    spaceId: string,
    sessionId: string,
    userId: string,
    dto: RescheduleSessionDto,
  ) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const space = await this.requireActiveSpace(spaceId, userId);

    if (session.status !== MentoringSessionStatus.SCHEDULED) {
      throw new ConflictException(
        'Only a scheduled session can be rescheduled',
      );
    }

    const scheduledAt = new Date(dto.scheduledAt);
    const duration = dto.durationMinutes ?? session.durationMinutes;
    this.requireLeadTime(scheduledAt);
    await this.requireNoConflict(space, scheduledAt, duration, session.id);

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mentoringSession.update({
        where: { id: session.id },
        data: {
          pendingScheduledAt: scheduledAt,
          pendingDurationMinutes: duration,
          pendingProposedById: userId,
          pendingReason: dto.reason || null,
        },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.RESCHEDULE_PROPOSED,
          fromScheduledAt: session.scheduledAt,
          toScheduledAt: scheduledAt,
          reason: dto.reason || null,
        },
      });
      return row;
    });

    await this.notifyOther(
      space,
      userId,
      'Session reschedule proposed',
      `"${session.title}"`,
    );
    return this.view(updated, userId);
  }

  async cancel(
    spaceId: string,
    sessionId: string,
    userId: string,
    dto: CancelSessionDto,
  ) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const space = await this.requireActiveSpace(spaceId, userId);

    if (
      session.status !== MentoringSessionStatus.SCHEDULED &&
      session.status !== MentoringSessionStatus.PROPOSED
    ) {
      throw new ConflictException('Only a live session can be cancelled');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mentoringSession.update({
        where: { id: session.id },
        data: {
          status: MentoringSessionStatus.CANCELLED,
          declineReason: dto.reason,
          pendingScheduledAt: null,
          pendingDurationMinutes: null,
          pendingProposedById: null,
          pendingReason: null,
        },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.CANCELLED,
          reason: dto.reason,
        },
      });
      return row;
    });

    await this.notifyOther(
      space,
      userId,
      'Session cancelled',
      `"${session.title}"`,
    );
    return this.view(updated, userId);
  }

  async update(
    spaceId: string,
    sessionId: string,
    userId: string,
    dto: UpdateSessionDto,
  ) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    await this.requireActiveSpace(spaceId, userId);

    if (session.status === MentoringSessionStatus.COMPLETED) {
      throw new ConflictException('A completed session cannot be edited');
    }

    const updated = await this.prisma.mentoringSession.update({
      where: { id: session.id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.topic !== undefined ? { topic: dto.topic || null } : {}),
        ...(dto.mode !== undefined ? { mode: dto.mode } : {}),
        ...(dto.location !== undefined
          ? { location: dto.location || null }
          : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes || null } : {}),
      },
      select: SESSION_SELECT,
    });

    return this.view(updated, userId);
  }

  // Withdrawing is proposer-only and only removes a still-pending proposal.
  async remove(spaceId: string, sessionId: string, userId: string) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const space = await this.requireActiveSpace(spaceId, userId);

    if (session.status === MentoringSessionStatus.COMPLETED) {
      throw new ConflictException('A completed session cannot be deleted');
    }
    if (!canWithdraw(session, userId)) {
      throw new ForbiddenException('Only the proposer can withdraw a session');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.mentoringSession.update({
        where: { id: session.id },
        data: { status: MentoringSessionStatus.CANCELLED },
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.CANCELLED,
          reason: 'Withdrawn by proposer',
        },
      });
    });
  }

  // Marking held is the only path that increments the mentor's sessionsHeld.
  async complete(spaceId: string, sessionId: string, userId: string) {
    const session = await this.requireSession(spaceId, sessionId, userId);
    const space = await this.requireActiveSpace(spaceId, userId);

    if (session.status !== MentoringSessionStatus.SCHEDULED) {
      throw new ConflictException('Only a scheduled session can be completed');
    }

    const completedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.mentoringSession.update({
        where: { id: session.id },
        data: {
          status: MentoringSessionStatus.COMPLETED,
          completedAt,
          pendingScheduledAt: null,
          pendingDurationMinutes: null,
          pendingProposedById: null,
          pendingReason: null,
        },
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.COMPLETED,
        },
      });
      await tx.mentoringProfile.updateMany({
        where: { userId: space.mentorId },
        data: { sessionsHeld: { increment: 1 } },
      });
    });

    await this.badges.evaluate(space.mentorId);
    await this.badges.evaluate(space.menteeId);
    await this.notifyOther(
      space,
      userId,
      'Session completed',
      `"${session.title}"`,
    );

    return this.detail(spaceId, sessionId, userId);
  }

  private async confirm(space: Space, session: Session, userId: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mentoringSession.update({
        where: { id: session.id },
        data: { status: MentoringSessionStatus.SCHEDULED },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.CONFIRMED,
          toScheduledAt: session.scheduledAt,
        },
      });
      return row;
    });

    await this.notifyOther(
      space,
      userId,
      'Session confirmed',
      `"${session.title}"`,
    );
    return this.view(updated, userId);
  }

  private async confirmReschedule(
    space: Space,
    session: Session,
    userId: string,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mentoringSession.update({
        where: { id: session.id },
        data: {
          scheduledAt: session.pendingScheduledAt!,
          durationMinutes:
            session.pendingDurationMinutes ?? session.durationMinutes,
          pendingScheduledAt: null,
          pendingDurationMinutes: null,
          pendingProposedById: null,
          pendingReason: null,
        },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: MentoringSessionEventType.RESCHEDULE_CONFIRMED,
          fromScheduledAt: session.scheduledAt,
          toScheduledAt: session.pendingScheduledAt,
        },
      });
      return row;
    });

    await this.notifyOther(
      space,
      userId,
      'Session rescheduled',
      `"${session.title}" has a new time`,
    );
    return this.view(updated, userId);
  }

  private async decline(
    space: Space,
    session: Session,
    userId: string,
    reason: string,
  ) {
    const clearingReschedule = !!session.pendingScheduledAt;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.mentoringSession.update({
        where: { id: session.id },
        data: clearingReschedule
          ? {
              pendingScheduledAt: null,
              pendingDurationMinutes: null,
              pendingProposedById: null,
              pendingReason: null,
            }
          : { status: MentoringSessionStatus.DECLINED, declineReason: reason },
        select: SESSION_SELECT,
      });
      await tx.mentoringSessionEvent.create({
        data: {
          sessionId: session.id,
          workspaceId: space.id,
          actorId: userId,
          type: clearingReschedule
            ? MentoringSessionEventType.RESCHEDULE_DECLINED
            : MentoringSessionEventType.DECLINED,
          reason,
        },
      });
      return row;
    });

    await this.notifyOther(space, userId, 'Session declined', reason);
    return this.view(updated, userId);
  }

  private view(session: Session, userId: string) {
    return {
      ...session,
      outsideAvailability: false,
      proposedByRole:
        session.proposedById === session.mentorId ? 'MENTOR' : 'MENTEE',
      pendingProposedByRole: session.pendingProposedById
        ? session.pendingProposedById === session.mentorId
          ? 'MENTOR'
          : 'MENTEE'
        : null,
      canRespond: canRespond(session, userId),
      canWithdraw: canWithdraw(session, userId),
      isPast: session.scheduledAt < new Date(),
    };
  }

  private requireLeadTime(scheduledAt: Date) {
    if (scheduledAt.getTime() - Date.now() < MIN_LEAD_MINUTES * 60_000) {
      throw new BadRequestException(
        `A session must start at least ${MIN_LEAD_MINUTES} minutes from now`,
      );
    }
  }

  // Conflicts are checked for both participants across all their spaces.
  private async requireNoConflict(
    space: Space,
    scheduledAt: Date,
    durationMinutes: number,
    excludeId?: string,
  ) {
    const start = scheduledAt;
    const end = endOf(start, durationMinutes);

    const candidates = await this.prisma.mentoringSession.findMany({
      where: {
        status: {
          in: [
            MentoringSessionStatus.PROPOSED,
            MentoringSessionStatus.SCHEDULED,
          ],
        },
        OR: [
          { mentorId: { in: [space.mentorId, space.menteeId] } },
          { menteeId: { in: [space.mentorId, space.menteeId] } },
        ],
        ...(excludeId ? { id: { not: excludeId } } : {}),
        scheduledAt: {
          gte: new Date(start.getTime() - 24 * 60 * 60 * 1000),
          lte: new Date(end.getTime() + 24 * 60 * 60 * 1000),
        },
      },
      select: { id: true, scheduledAt: true, durationMinutes: true },
    });

    const clash = candidates.find((row) =>
      overlaps(
        start,
        end,
        row.scheduledAt,
        endOf(row.scheduledAt, row.durationMinutes),
      ),
    );
    if (clash) {
      throw new ConflictException(
        'The time overlaps another mentoring session',
      );
    }
  }

  private async mentorHasSlots(mentorId: string) {
    return !!(await this.prisma.mentoringSlot.findFirst({
      where: { userId: mentorId },
      select: { id: true },
    }));
  }

  private async insideMentorSlot(
    mentorId: string,
    start: Date,
    durationMinutes: number,
  ) {
    const weekday = weekdayOf(start);
    const startTime = localTimeOf(start);
    const endTime = localTimeOf(endOf(start, durationMinutes));

    const slot = await this.prisma.mentoringSlot.findFirst({
      where: {
        userId: mentorId,
        weekday,
        startTime: { lte: startTime },
        endTime: { gte: endTime },
      },
      select: { id: true },
    });
    return !!slot;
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

  private async requireSpace(spaceId: string, userId: string): Promise<Space> {
    const space = await this.prisma.mentoringWorkspace.findFirst({
      where: { id: spaceId, OR: [{ mentorId: userId }, { menteeId: userId }] },
      select: { id: true, mentorId: true, menteeId: true, status: true },
    });
    if (!space) {
      throw new NotFoundException('Mentoring space not found');
    }
    return space;
  }

  private async requireActiveSpace(
    spaceId: string,
    userId: string,
  ): Promise<Space> {
    const space = await this.requireSpace(spaceId, userId);
    if (space.status !== MentoringWorkspaceStatus.ACTIVE) {
      throw new ConflictException('This mentoring program is closed');
    }
    return space;
  }

  private async requireSession(
    spaceId: string,
    sessionId: string,
    userId: string,
  ) {
    const session = await this.prisma.mentoringSession.findFirst({
      where: {
        id: sessionId,
        workspaceId: spaceId,
        OR: [{ mentorId: userId }, { menteeId: userId }],
      },
      select: SESSION_SELECT,
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    return session;
  }
}
