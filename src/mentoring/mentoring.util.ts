import {
  MentoringSessionStatus,
  MentoringWorkspaceStatus,
} from '@prisma/client';
import {
  tagAffinity,
  tagPositionWeight,
} from '../personalization/personalization.util';
import type { AffinityMap } from '../personalization/personalization.types';
import {
  MAX_EXPERTISE_TAGS,
  MENTOR_WEIGHTS,
  RESPONSE_SPEED_HOURS,
} from './mentoring.constants';

// The largest raw score reachable, used to place matchScore on the same 0..1
// scale the content feeds report, so a cross-module surface can order them.
const MENTOR_SCORE_CEILING = (() => {
  let positional = 0;
  for (let index = 0; index < MAX_EXPERTISE_TAGS; index += 1) {
    positional += tagPositionWeight(index);
  }
  return (
    MENTOR_WEIGHTS.expertise * positional +
    MENTOR_WEIGHTS.course +
    MENTOR_WEIGHTS.program +
    MENTOR_WEIGHTS.rating +
    MENTOR_WEIGHTS.capacity +
    MENTOR_WEIGHTS.response
  );
})();

export interface MentorSignals {
  expertise: string[];
  courseCodes: string[];
  program: string;
  ratingAvg: number;
  ratingCount: number;
  freeSlots: number;
  responseHours: number | null;
}

export interface MentorContext {
  // The same affinity map the content feeds use, so a strong tag outranks a weak one.
  affinity: AffinityMap;
  courseCode?: string | null;
  program?: string | null;
}

// Deterministic weighted sum; no AI dependency.
export function scoreMentor(
  mentor: MentorSignals,
  context: MentorContext,
  positionWeight: (index: number) => number = tagPositionWeight,
): number {
  // Position weights the mentor's own ordering of their expertise; the affinity
  // map weights how much this viewer cares about that tag. Both must be present.
  let expertise = 0;
  mentor.expertise.forEach((tag, index) => {
    expertise +=
      MENTOR_WEIGHTS.expertise *
      tagAffinity(tag, context.affinity) *
      positionWeight(index);
  });

  const courseMatch =
    context.courseCode &&
    mentor.courseCodes.some(
      (code) => code.toUpperCase() === context.courseCode!.toUpperCase(),
    )
      ? MENTOR_WEIGHTS.course
      : 0;

  const programMatch =
    context.program &&
    mentor.program.toLowerCase() === context.program.toLowerCase()
      ? MENTOR_WEIGHTS.program
      : 0;

  const rating = mentor.ratingCount
    ? MENTOR_WEIGHTS.rating * (Math.max(0, Math.min(5, mentor.ratingAvg)) / 5)
    : 0;

  const capacity = mentor.freeSlots > 0 ? MENTOR_WEIGHTS.capacity : 0;

  const response =
    mentor.responseHours === null
      ? MENTOR_WEIGHTS.response * 0.5
      : MENTOR_WEIGHTS.response *
        Math.max(0, 1 - mentor.responseHours / RESPONSE_SPEED_HOURS);

  return (
    Math.round(
      (expertise + courseMatch + programMatch + rating + capacity + response) *
        1000,
    ) / 1000
  );
}

// Raw scores are ordering-only; the API reports matchScore on the same 0..1
// scale as the content feeds so the UI can compare across modules.
export function mentorMatchScore(raw: number): number {
  return (
    Math.round(Math.max(0, Math.min(1, raw / MENTOR_SCORE_CEILING)) * 1000) /
    1000
  );
}

export function progressOf(
  goals: { target: number; progress: number; isAchieved: boolean }[],
) {
  const stepsTotal = goals.reduce((total, goal) => total + goal.target, 0);
  const stepsDone = goals.reduce((total, goal) => total + goal.progress, 0);
  const goalsAchieved = goals.filter((goal) => goal.isAchieved).length;

  return {
    percent: stepsTotal ? Math.round((stepsDone / stepsTotal) * 100) : 0,
    goalsTotal: goals.length,
    goalsAchieved,
    stepsDone,
    stepsTotal,
  };
}

export function isActiveProgram(status: MentoringWorkspaceStatus): boolean {
  return status === MentoringWorkspaceStatus.ACTIVE;
}

export const FINISHED_SESSION_STATUSES: MentoringSessionStatus[] = [
  MentoringSessionStatus.COMPLETED,
  MentoringSessionStatus.DECLINED,
  MentoringSessionStatus.CANCELLED,
  MentoringSessionStatus.EXPIRED,
];

export function badgeCodesFor(input: {
  acceptedRequests: number;
  sessionsHeld: number;
  completedMentorships: number;
  ratingAvg: number;
  ratingCount: number;
  goalsAchieved: number;
  menteeSessionsHeld: number;
  menteeProgramsCompleted: number;
}): string[] {
  const codes: string[] = [];

  if (input.acceptedRequests >= 1) codes.push('MENTOR_FIRST_MENTEE');
  if (input.sessionsHeld >= 10) codes.push('MENTOR_TEN_SESSIONS');
  if (input.completedMentorships >= 5) codes.push('MENTOR_FIVE_COMPLETED');
  if (input.ratingCount >= 3 && input.ratingAvg >= 4.5)
    codes.push('MENTOR_TOP_RATED');
  if (input.goalsAchieved >= 1) codes.push('MENTEE_GOAL_ACHIEVED');
  if (input.menteeSessionsHeld >= 5) codes.push('MENTEE_CONSISTENT_LEARNER');
  if (input.menteeProgramsCompleted >= 1) codes.push('MENTEE_FIRST_PROGRAM');

  return codes;
}

export interface SessionView {
  id: string;
  status: MentoringSessionStatus;
  proposedById: string | null;
  pendingScheduledAt: Date | null;
  pendingProposedById: string | null;
  scheduledAt: Date;
}

// A reschedule keeps status SCHEDULED, so the snapshot decides who may respond.
export function canRespond(session: SessionView, userId: string): boolean {
  if (session.pendingScheduledAt) {
    return (
      !!session.pendingProposedById && session.pendingProposedById !== userId
    );
  }
  return session.status === 'PROPOSED' && session.proposedById !== userId;
}

export function canWithdraw(session: SessionView, userId: string): boolean {
  return (
    session.status === 'PROPOSED' &&
    session.proposedById === userId &&
    !session.pendingScheduledAt
  );
}
