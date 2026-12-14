import { Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { PUSH_TTL_SECONDS } from './push.constants';

/** What the service worker receives, as JSON, in the `push` event. */
export interface PushMessage {
  title: string;
  body: string;
  /** Same-origin path the tap opens. Always set; falls back to the centre. */
  url: string;
  /** The notification type: a newer push of the same type replaces the older. */
  tag?: string;
  notificationId?: string;
}

/**
 * One delivery to one device. The job names the device by endpoint only: keys
 * are re-read at delivery time, so a device that signed out or moved to another
 * account between enqueue and delivery is never sent the previous user's text.
 */
export interface PushJob {
  userId: string;
  endpoint: string;
  message: PushMessage;
}

export type PushOutcome = 'sent' | 'skipped' | 'gone' | 'rejected';

interface Vapid {
  subject: string;
  publicKey: string;
  privateKey: string;
}

function readVapid(): Vapid | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) {
    return null;
  }
  return { publicKey, privateKey, subject };
}

@Injectable()
export class PushSender {
  private readonly logger = new Logger(PushSender.name);
  private readonly vapid: Vapid | null;

  constructor(private readonly prisma: PrismaService) {
    this.vapid = readVapid();
    if (!this.vapid) {
      this.logger.warn(
        'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT is unset: Web Push is disabled',
      );
    } else if (!/^(mailto:|https:\/\/)/.test(this.vapid.subject)) {
      // web-push would throw on every send; refusing once here is clearer.
      this.logger.warn(
        'VAPID_SUBJECT must start with mailto: or https:// — Web Push is disabled',
      );
      this.vapid = null;
    }
  }

  configured(): boolean {
    return this.vapid !== null;
  }

  /**
   * Resolves for every outcome that retrying cannot change; throws only for the
   * ones it can (network failure, 429, 5xx), so BullMQ's backoff applies there.
   */
  async deliver(job: PushJob): Promise<PushOutcome> {
    if (!this.vapid) {
      return 'skipped';
    }

    const subscription = await this.prisma.pushSubscription.findFirst({
      where: { endpoint: job.endpoint, userId: job.userId },
      select: { endpoint: true, p256dh: true, auth: true },
    });
    if (!subscription) {
      return 'skipped';
    }

    try {
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        JSON.stringify(job.message),
        {
          vapidDetails: this.vapid,
          TTL: PUSH_TTL_SECONDS,
          urgency: 'normal',
          timeout: 10_000,
        },
      );
      return 'sent';
    } catch (error) {
      const status =
        error instanceof webpush.WebPushError ? error.statusCode : undefined;

      // The browser dropped this subscription; it will never accept again.
      if (status === 404 || status === 410) {
        await this.prisma.pushSubscription.deleteMany({
          where: { endpoint: subscription.endpoint },
        });
        return 'gone';
      }

      // Any other 4xx (bad payload, VAPID mismatch) fails the same way on retry.
      // The endpoint is a bearer capability, so it is never logged.
      if (status && status >= 400 && status < 500 && status !== 429) {
        this.logger.warn(
          `Push service rejected delivery for ${job.userId} with ${status}`,
        );
        return 'rejected';
      }

      throw error;
    }
  }
}
