import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MentoringRequestStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { CreateReportDto } from './dto/safety.dto';

@Injectable()
export class MentoringSafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
  ) {}

  // Delegates to the shared report module so one admin queue sees every report.
  async report(reporterId: string, dto: CreateReportDto) {
    return this.reports.create(reporterId, {
      targetType: 'MENTORING',
      targetId: dto.workspaceId,
      contextId: dto.sessionId,
      reason: dto.reason,
      details: dto.details,
    });
  }

  async myReports(userId: string) {
    return this.reports.mine(userId, { targetType: 'MENTORING' });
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
