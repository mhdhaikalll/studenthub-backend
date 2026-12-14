import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { EmailService } from '../auth/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { pushUrlFor } from '../push/push-url';
import { PushService } from '../push/push.service';
import { shouldEmail } from './notification-email.policy';
import { NotificationsGateway } from './notifications.gateway';

export interface CreateNotification {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  referenceId?: string;
  /**
   * Where a tap on the system notification lands. Push-only, never stored;
   * defaults to `pushUrlFor(type, referenceId)`. Set it when the type alone
   * cannot tell (REPORT: admins get the queue, the reporter gets nothing).
   */
  url?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificationsGateway,
    private readonly email: EmailService,
    private readonly push: PushService,
  ) {}

  // Fan-out must never fail the action that triggered it.
  async create(input: CreateNotification) {
    // `url` is not a column: passing it to Prisma would fail the whole create.
    const { url, ...row } = input;
    try {
      const notification = await this.prisma.notification.create({
        data: row,
      });
      this.gateway.emitToUser(input.userId, notification);
      if (shouldEmail(input.type)) {
        void this.emailFor(input).catch(() => undefined);
      }
      void this.push
        .send({
          userId: input.userId,
          title: input.title,
          body: input.message,
          tag: input.type,
          url: url ?? pushUrlFor(input.type, input.referenceId),
          notificationId: notification.id,
        })
        .catch(() => undefined);
      return notification;
    } catch (error) {
      this.logger.error(
        `Notification create failed for ${input.userId}`,
        error as Error,
      );
      return null;
    }
  }

  // The email address is only looked up for allowlisted types, so the common
  // in-app-only path pays no extra query. Fire-and-forget by design.
  private async emailFor(input: CreateNotification): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { email: true },
    });
    if (!user) {
      return;
    }
    await this.email.sendNotification(user.email, input.title, input.message);
  }

  async list(userId: string, page = 1, limit = 20, unreadOnly = false) {
    const where = { userId, ...(unreadOnly ? { isRead: false } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.notification.count({ where }),
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  // Scoped to the caller; another user's notification is a 404, never a 403.
  async markRead(userId: string, id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true },
    });
    if (!count) {
      throw new NotFoundException('Notification not found');
    }
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }
}
