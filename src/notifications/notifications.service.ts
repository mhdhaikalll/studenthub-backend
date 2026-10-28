import { Injectable, Logger } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateNotification {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  referenceId?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Fan-out must never fail the action that triggered it.
  // shortcut: no socket emit yet, add it with SocketModule in the notification module.
  async create(input: CreateNotification) {
    try {
      return await this.prisma.notification.create({ data: input });
    } catch (error) {
      this.logger.error(
        `Notification create failed for ${input.userId}`,
        error as Error,
      );
      return null;
    }
  }
}
