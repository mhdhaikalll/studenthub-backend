import { Injectable, Logger } from '@nestjs/common';
import { NotificationType, TaskStatus } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { SWEEP_INTERVAL_MS } from '../mentoring/mentoring.constants';
import { dueDateKey } from './planner.time';
import { reminderWindow } from './planner.service';

const REMINDER_TYPES = [TaskStatus.TODO, TaskStatus.IN_PROGRESS];

@Injectable()
export class PlannerReminderService {
  private readonly logger = new Logger(PlannerReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // Runs on a timer regardless of Redis: unlike mentoring there is no BullMQ
  // worker for the planner, so skipping the timer when Redis exists would mean
  // no reminder is ever sent. The claim in sweep() is a database-level lock, so
  // several replicas running this timer cannot double-send.
  onModuleInit(): void {
    const timer = setInterval(
      () => void this.sweepGuarded(),
      SWEEP_INTERVAL_MS,
    );
    timer.unref?.();
    // A failing first sweep must not become an unhandled rejection that kills boot.
    void this.sweepGuarded();
  }

  /** Idempotent: each task is claimed with `remindedAt: null` before notifying. */
  async sweep(now = new Date()) {
    const { dueAfter, dueBefore } = reminderWindow(now);
    const candidates = await this.prisma.plannerTask.findMany({
      where: {
        status: { in: REMINDER_TYPES },
        dueDate: { gte: dueAfter, lte: dueBefore },
        remindedAt: null,
      },
      select: { id: true, userId: true, title: true, dueDate: true },
      take: 200,
    });

    let sent = 0;
    for (const task of candidates) {
      // The range guarantees a deadline, but the column itself is nullable.
      if (!task.dueDate) {
        continue;
      }

      // The claim is the lock: a concurrent or retried sweep sees count 0.
      const claimed = await this.prisma.plannerTask.updateMany({
        where: { id: task.id, remindedAt: null },
        data: { remindedAt: now },
      });
      if (!claimed.count) {
        continue;
      }
      sent += 1;

      await this.notifications.create({
        userId: task.userId,
        type: NotificationType.PLANNER_REMINDER,
        title: 'Task due tomorrow',
        message: `"${task.title}" is due ${dueDateKey(task.dueDate)}`,
        referenceId: task.id,
      });
    }
    return { sent };
  }

  private async sweepGuarded(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.error('Planner reminder sweep failed', error as Error);
    }
  }
}
