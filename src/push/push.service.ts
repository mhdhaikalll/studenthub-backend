import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { SubscribePushDto } from './dto/push.dto';
import { PushJob, PushMessage, PushSender } from './push-sender';
import {
  PUSH_BODY_MAX,
  PUSH_JOB,
  PUSH_QUEUE,
  PUSH_TITLE_MAX,
} from './push.constants';
import { PUSH_FALLBACK_URL } from './push-url';

export interface PushPayload {
  userId: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  notificationId?: string;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Subscriptions live in Postgres; delivery is signed and sent from this process
 * with `web-push`. With Redis configured each device is one BullMQ job, so a
 * slow or flaky push service retries in the background; without Redis (local
 * dev) delivery runs inline, once.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSender,
    @Optional()
    @InjectQueue(PUSH_QUEUE)
    private readonly queue?: Queue<PushJob>,
  ) {}

  // Upsert on the endpoint: the same device may re-register under a new user.
  async subscribe(userId: string, dto: SubscribePushDto): Promise<void> {
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: {
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.p256dh,
        auth: dto.auth,
        userAgent: dto.userAgent,
      },
      update: {
        userId,
        p256dh: dto.p256dh,
        auth: dto.auth,
        userAgent: dto.userAgent,
      },
    });
  }

  // Scoped to the caller: another user's endpoint is a no-op, never a leak.
  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({
      where: { endpoint, userId },
    });
  }

  // Delivery must never fail the action that triggered it, mirroring
  // NotificationsService.create. Unconfigured VAPID is a no-op, not an error.
  async send(payload: PushPayload): Promise<void> {
    if (!this.sender.configured()) {
      return;
    }

    try {
      const subscriptions = await this.prisma.pushSubscription.findMany({
        where: { userId: payload.userId },
        select: { endpoint: true },
      });
      if (!subscriptions.length) {
        return;
      }

      const message: PushMessage = {
        title: clip(payload.title, PUSH_TITLE_MAX),
        body: clip(payload.body, PUSH_BODY_MAX),
        url: payload.url ?? PUSH_FALLBACK_URL,
        tag: payload.tag,
        notificationId: payload.notificationId,
      };
      const jobs: PushJob[] = subscriptions.map(({ endpoint }) => ({
        userId: payload.userId,
        endpoint,
        message,
      }));

      if (this.queue) {
        await this.queue.addBulk(
          jobs.map((data) => ({ name: PUSH_JOB, data })),
        );
        return;
      }

      await Promise.all(
        jobs.map((job) =>
          this.sender.deliver(job).catch((error: Error) => {
            this.logger.error(
              `Push delivery failed for ${payload.userId}: ${error.message}`,
            );
          }),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Push fan-out failed for ${payload.userId}`,
        error as Error,
      );
    }
  }
}
