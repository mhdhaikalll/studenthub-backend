import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  MentoringSessionEventType,
  MentoringSessionStatus,
  NotificationType,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { redisUrl } from '../redis/redis.config';
import {
  REMINDER_1H_MS,
  REMINDER_24H_MS,
  SWEEP_INTERVAL_MS,
} from './mentoring.constants';
import { endOf } from './mentoring.time';

@Injectable()
export class MentoringExpiryService implements OnModuleInit {
  private readonly logger = new Logger(MentoringExpiryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // Without Redis there is no BullMQ, so nothing else would ever run the sweep.
  onModuleInit(): void {
    if (redisUrl()) {
      return;
    }
    const timer = setInterval(
      () => void this.sweepGuarded(),
      SWEEP_INTERVAL_MS,
    );
    timer.unref?.();
    // A failing first sweep must not become an unhandled rejection that kills boot.
    void this.sweepGuarded();
  }

  // Scheduled by MentoringProcessor when Redis is present; every claim is
  // idempotent, so an overlapping or retried run cannot double-send.
  async sweep() {
    const now = new Date();
    const [expiredProposals, reminders24, reminders1] = await Promise.all([
      this.expireProposals(now),
      this.sendReminders(now, REMINDER_24H_MS, 'reminded24At', 24),
      this.sendReminders(now, REMINDER_1H_MS, 'reminded1hAt', 1),
    ]);

    return { expiredProposals, reminders24, reminders1 };
  }

  private async sweepGuarded(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.error('Mentoring sweep failed', error as Error);
    }
  }

  private async expireProposals(now: Date) {
    const stale = await this.prisma.mentoringSession.findMany({
      where: {
        status: MentoringSessionStatus.PROPOSED,
        scheduledAt: { lt: now },
      },
      select: {
        id: true,
        workspaceId: true,
        scheduledAt: true,
        mentorId: true,
        menteeId: true,
      },
      take: 100,
    });

    const claimed = await this.claimExpired(stale);
    await this.notifyExpired(claimed);
    return claimed.length;
  }

  // The claim is the lock, so it stays serial; the work after it is batchable.
  private async claimExpired<T extends { id: string }>(
    stale: T[],
  ): Promise<T[]> {
    const claimed: T[] = [];
    for (const session of stale) {
      const result = await this.prisma.mentoringSession.updateMany({
        where: { id: session.id, status: MentoringSessionStatus.PROPOSED },
        data: { status: MentoringSessionStatus.EXPIRED },
      });
      if (!result.count) {
        continue;
      }
      claimed.push(session);
    }
    return claimed;
  }

  private async notifyExpired(
    claimed: {
      id: string;
      scheduledAt: Date;
      workspaceId: string;
      mentorId: string;
      menteeId: string;
    }[],
  ) {
    await Promise.allSettled(
      claimed.map(async (session) => {
        await this.prisma.mentoringSessionEvent.create({
          data: {
            sessionId: session.id,
            workspaceId: session.workspaceId,
            actorId: null,
            type: MentoringSessionEventType.EXPIRED,
            fromScheduledAt: session.scheduledAt,
          },
        });

        await Promise.allSettled(
          [session.mentorId, session.menteeId].map((userId) =>
            this.notifications.create({
              userId,
              type: NotificationType.MENTORING_SESSION,
              title: 'Session proposal expired',
              message: 'A proposed session passed without confirmation',
              referenceId: session.id,
            }),
          ),
        );
      }),
    );
  }

  // The marker is claimed before notifying, so a double sweep cannot double-send.
  private async sendReminders(
    now: Date,
    windowMs: number,
    marker: 'reminded24At' | 'reminded1hAt',
    hours: number,
  ) {
    const until = new Date(now.getTime() + windowMs);
    const candidates = await this.prisma.mentoringSession.findMany({
      where: {
        status: MentoringSessionStatus.SCHEDULED,
        scheduledAt: { gt: now, lte: until },
        [marker]: null,
      },
      select: {
        id: true,
        workspaceId: true,
        title: true,
        scheduledAt: true,
        durationMinutes: true,
        mentorId: true,
        menteeId: true,
      },
      take: 100,
    });

    const nowed = candidates.filter(
      (session) => endOf(session.scheduledAt, session.durationMinutes) > now,
    );
    const claimed = await this.claimReminders(nowed, now, marker);
    await Promise.allSettled(
      claimed.map(async (session) => {
        await this.prisma.mentoringSessionEvent.create({
          data: {
            sessionId: session.id,
            workspaceId: session.workspaceId,
            actorId: null,
            type: MentoringSessionEventType.REMINDER_SENT,
            reason: `${hours}h reminder`,
          },
        });

        await Promise.allSettled(
          [session.mentorId, session.menteeId].map((userId) =>
            this.notifications.create({
              userId,
              type: NotificationType.MENTORING_SESSION,
              title: `Session in ${hours} hour${hours === 1 ? '' : 's'}`,
              message: `"${session.title}" is coming up`,
              referenceId: session.id,
            }),
          ),
        );
      }),
    );
    return claimed.length;
  }

  // Serial on purpose: the `marker: null` predicate is the idempotency lock.
  private async claimReminders<
    T extends {
      id: string;
      scheduledAt: Date;
      durationMinutes: number;
    },
  >(
    candidates: T[],
    now: Date,
    marker: 'reminded24At' | 'reminded1hAt',
  ): Promise<T[]> {
    const claimed: T[] = [];
    for (const session of candidates) {
      const result = await this.prisma.mentoringSession.updateMany({
        where: { id: session.id, [marker]: null },
        data: { [marker]: now },
      });
      if (result.count) {
        claimed.push(session);
      }
    }
    return claimed;
  }
}
