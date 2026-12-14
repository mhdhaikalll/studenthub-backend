import { Injectable } from '@nestjs/common';
import { MentoringWorkspaceStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  SHARED_RESOURCE_DOWNLOADERS,
  USEFUL_QUESTION_SCORE,
} from './badges.catalogue';

export interface MentoringCounters {
  acceptedRequests: number;
  sessionsHeld: number;
  completedMentorships: number;
  ratingAvg: number;
  ratingCount: number;
  goalsAchieved: number;
  menteeSessionsHeld: number;
  menteeProgramsCompleted: number;
}

export interface ContentCounters {
  /** Highest net score from other students on one of your visible discussions. */
  bestQuestionScore: number;
  /** Most distinct other downloaders on one of your visible resources. */
  bestResourceDownloaders: number;
}

/**
 * The numbers every badge rule reads. Kept apart from awarding so the progress
 * endpoint and the award path can never compute a rule two different ways.
 */
@Injectable()
export class BadgeCountersService {
  constructor(private readonly prisma: PrismaService) {}

  // Moved verbatim from MentoringBadgeService.evaluate (20261209 change).
  async mentoring(userId: string): Promise<MentoringCounters> {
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
        where: { mentorId: userId, status: { in: ['ACCEPTED', 'COMPLETED'] } },
      }),
      this.prisma.mentoringSession.count({
        where: { mentorId: userId, status: 'COMPLETED' },
      }),
      this.prisma.mentoringWorkspace.count({
        where: { mentorId: userId, status: MentoringWorkspaceStatus.COMPLETED },
      }),
      this.prisma.mentoringSession.count({
        where: { menteeId: userId, status: 'COMPLETED' },
      }),
      this.prisma.mentoringWorkspace.count({
        where: { menteeId: userId, status: MentoringWorkspaceStatus.COMPLETED },
      }),
      this.prisma.mentoringGoal.count({
        where: { isAchieved: true, workspace: { menteeId: userId } },
      }),
    ]);

    return {
      acceptedRequests: accepted,
      sessionsHeld: profile?.sessionsHeld ?? sessionsHeld,
      completedMentorships: profile?.completedMentorships ?? completed,
      ratingAvg: profile?.ratingAvg ?? 0,
      ratingCount: profile?.ratingCount ?? 0,
      goalsAchieved: goals,
      menteeSessionsHeld: menteeSessions,
      menteeProgramsCompleted: menteeCompleted,
    };
  }

  /**
   * Only other students count, and only content still visible: your own vote
   * or download never counts, and hidden content stops counting.
   */
  async content(userId: string): Promise<ContentCounters> {
    const [questions, resources] = await Promise.all([
      this.prisma.discussionVote.groupBy({
        by: ['discussionId'],
        where: {
          userId: { not: userId },
          discussion: { authorId: userId, isHidden: false },
        },
        _sum: { value: true },
        orderBy: { _sum: { value: 'desc' } },
        take: 1,
      }),
      this.prisma.resourceDownload.groupBy({
        by: ['resourceId'],
        where: {
          userId: { not: userId },
          resource: { uploaderId: userId, isHidden: false },
        },
        _count: { userId: true },
        orderBy: { _count: { userId: 'desc' } },
        take: 1,
      }),
    ]);

    return {
      bestQuestionScore: Math.max(0, questions[0]?._sum.value ?? 0),
      bestResourceDownloaders: resources[0]?._count.userId ?? 0,
    };
  }
}

export function contentBadgeCodes(counters: ContentCounters): {
  DISCUSSIONS: string[];
  RESOURCES: string[];
} {
  return {
    DISCUSSIONS:
      counters.bestQuestionScore >= USEFUL_QUESTION_SCORE
        ? ['USEFUL_QUESTION']
        : [],
    RESOURCES:
      counters.bestResourceDownloaders >= SHARED_RESOURCE_DOWNLOADERS
        ? ['SHARED_RESOURCE']
        : [],
  };
}
