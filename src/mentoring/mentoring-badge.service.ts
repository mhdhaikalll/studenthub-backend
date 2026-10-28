import { Injectable, Logger } from '@nestjs/common';
import { MentoringWorkspaceStatus, NotificationType } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { BADGE_CATALOGUE } from './mentoring.constants';
import { badgeCodesFor } from './mentoring.util';

@Injectable()
export class MentoringBadgeService {
  private readonly logger = new Logger(MentoringBadgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  catalogue() {
    return BADGE_CATALOGUE;
  }

  async mine(userId: string) {
    return this.prisma.mentoringBadge.findMany({
      where: { userId },
      orderBy: { awardedAt: 'desc' },
    });
  }

  // Idempotent: UNIQUE(userId, code) plus skipDuplicates.
  async evaluate(userId: string) {
    try {
      const [
        profile,
        accepted,
        sessionsHeld,
        completed,
        menteeSessions,
        menteeCompleted,
        goals,
      ] = await Promise.all([
        this.prisma.mentoringProfile.findUnique({
          where: { userId },
          select: {
            ratingAvg: true,
            ratingCount: true,
            sessionsHeld: true,
            completedMentorships: true,
          },
        }),
        this.prisma.mentoringRequest.count({
          where: {
            mentorId: userId,
            status: { in: ['ACCEPTED', 'COMPLETED'] },
          },
        }),
        this.prisma.mentoringSession.count({
          where: { mentorId: userId, status: 'COMPLETED' },
        }),
        this.prisma.mentoringWorkspace.count({
          where: {
            mentorId: userId,
            status: MentoringWorkspaceStatus.COMPLETED,
          },
        }),
        this.prisma.mentoringSession.count({
          where: { menteeId: userId, status: 'COMPLETED' },
        }),
        this.prisma.mentoringWorkspace.count({
          where: {
            menteeId: userId,
            status: MentoringWorkspaceStatus.COMPLETED,
          },
        }),
        this.prisma.mentoringGoal.count({
          where: { isAchieved: true, workspace: { menteeId: userId } },
        }),
      ]);

      const codes = badgeCodesFor({
        acceptedRequests: accepted,
        sessionsHeld: profile?.sessionsHeld ?? sessionsHeld,
        completedMentorships: profile?.completedMentorships ?? completed,
        ratingAvg: profile?.ratingAvg ?? 0,
        ratingCount: profile?.ratingCount ?? 0,
        goalsAchieved: goals,
        menteeSessionsHeld: menteeSessions,
        menteeProgramsCompleted: menteeCompleted,
      });

      if (!codes.length) {
        return;
      }

      const owned = await this.prisma.mentoringBadge.findMany({
        where: { userId, code: { in: codes } },
        select: { code: true },
      });
      const ownedCodes = new Set(owned.map((row) => row.code));
      const fresh = codes.filter((code) => !ownedCodes.has(code));
      if (!fresh.length) {
        return;
      }

      await this.prisma.mentoringBadge.createMany({
        data: fresh.map((code) => {
          const meta = BADGE_CATALOGUE.find((entry) => entry.code === code)!;
          return {
            userId,
            code,
            audience: meta.audience,
            label: meta.label,
            description: meta.description,
          };
        }),
        skipDuplicates: true,
      });

      for (const code of fresh) {
        const meta = BADGE_CATALOGUE.find((entry) => entry.code === code)!;
        await this.notifications.create({
          userId,
          type: NotificationType.MENTORING_BADGE,
          title: 'Badge earned',
          message: meta.label,
          referenceId: code,
        });
      }
    } catch (error) {
      // Badge evaluation is never worth failing the transaction that triggered it.
      this.logger.warn(
        `Badge evaluation failed for ${userId}: ${(error as Error).message}`,
      );
    }
  }
}
