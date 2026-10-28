import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MentoringRequestStatus, NotificationType, Role } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReportDto } from './dto/safety.dto';

@Injectable()
export class MentoringSafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // The target is derived, never supplied: a report can only be against a co-participant.
  async report(reporterId: string, dto: CreateReportDto) {
    const space = await this.prisma.mentoringWorkspace.findFirst({
      where: {
        id: dto.workspaceId,
        OR: [{ mentorId: reporterId }, { menteeId: reporterId }],
      },
      select: { id: true, mentorId: true, menteeId: true },
    });
    if (!space) {
      throw new NotFoundException('Mentoring space not found');
    }

    if (dto.sessionId) {
      const session = await this.prisma.mentoringSession.findFirst({
        where: { id: dto.sessionId, workspaceId: space.id },
        select: { id: true },
      });
      if (!session) {
        throw new BadRequestException('Session does not belong to this space');
      }
    }

    const targetUserId =
      space.mentorId === reporterId ? space.menteeId : space.mentorId;

    const report = await this.prisma.mentoringReport.create({
      data: {
        reporterId,
        targetUserId,
        workspaceId: space.id,
        sessionId: dto.sessionId ?? null,
        reason: dto.reason,
        details: dto.details,
      },
    });

    const admins = await this.prisma.user.findMany({
      where: { role: Role.ADMIN },
      select: { id: true },
    });
    for (const admin of admins) {
      await this.notifications.create({
        userId: admin.id,
        type: NotificationType.MENTORING_REPORT,
        title: 'Mentoring report filed',
        message: `A ${dto.reason.toLowerCase().replace(/_/g, ' ')} report needs review`,
        referenceId: report.id,
      });
    }

    return report;
  }

  async myReports(userId: string) {
    return this.prisma.mentoringReport.findMany({
      where: { reporterId: userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // One-way and idempotent; blocking also kills any live invitation between the pair.
  async block(userId: string, blockedUserId: string) {
    if (userId === blockedUserId) {
      throw new BadRequestException('You cannot block yourself');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: blockedUserId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction([
      this.prisma.mentoringBlock.upsert({
        where: { userId_blockedUserId: { userId, blockedUserId } },
        create: { userId, blockedUserId },
        update: {},
      }),
      this.prisma.mentoringRequest.updateMany({
        where: {
          status: MentoringRequestStatus.PENDING,
          OR: [
            { mentorId: userId, menteeId: blockedUserId },
            { mentorId: blockedUserId, menteeId: userId },
          ],
        },
        data: {
          status: MentoringRequestStatus.CANCELLED,
          respondedAt: new Date(),
        },
      }),
    ]);
  }

  async unblock(userId: string, blockedUserId: string) {
    await this.prisma.mentoringBlock.deleteMany({
      where: { userId, blockedUserId },
    });
  }

  async blocks(userId: string) {
    return this.prisma.mentoringBlock.findMany({
      where: { userId },
      select: {
        id: true,
        createdAt: true,
        blockedUser: { select: { id: true, fullName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
