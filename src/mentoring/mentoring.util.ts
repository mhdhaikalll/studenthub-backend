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
  RATING_PRIOR_MEAN,
  RATING_PRIOR_WEIGHT,
  RESPONSE_NEUTRAL,
  RESPONSE_SPEED_HOURS,
} from './mentoring.constants';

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
  // An explicit course the caller asked about.
  courseCode?: string | null;
  // Courses inferred from the viewer's own activity; only used when no explicit
  // `courseCode` is given, so a caller's choice always wins.
  courseCodes?: string[];
  program?: string | null;
}

export type MentorMatchLevel = 'STRONG' | 'GOOD' | 'FAIR';

// A mentor with no relevant match still scores about 0.23 (neutral rating,
// response and capacity), so the number is not a percentage. Clients should show
// this label instead. Thresholds follow the observed spread (median ~0.33,
// best ~0.49, max ~0.65).
export function mentorMatchLevel(score: number): MentorMatchLevel {
  if (score >= 0.5) {
    return 'STRONG';
  }
  return score >= 0.35 ? 'GOOD' : 'FAIR';
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

// Expertise criterion, 0..1: the position- and affinity-weighted share of the
// mentor's own tags that the viewer cares about (precision, not tag count), so
// a specialist is not out-scored by a mentor who simply lists five tags.
// Position weights the mentor's own ordering; affinity weights the viewer's interest.
function expertiseCriterion(
  expertise: string[],
  affinity: AffinityMap,
  positionWeight: (index: number) => number,
): number {
  const tags = expertise.slice(0, MAX_EXPERTISE_TAGS);
  let matched = 0;
  let possible = 0;
  tags.forEach((tag, index) => {
    const weight = positionWeight(index);
    matched += tagAffinity(tag, affinity) * weight;
    possible += weight;
  });
  return possible ? clamp01(matched / possible) : 0;
}

// Bayesian average on the 1..5 scale, mapped to 0..1. Zero reviews yields the
// prior (neutral) instead of zero, so new mentors are not buried.
function ratingCriterion(ratingAvg: number, ratingCount: number): number {
  const count = Math.max(0, ratingCount);
  const avg = Math.max(0, Math.min(5, ratingAvg));
  const bayesian =
    (count * avg + RATING_PRIOR_WEIGHT * RATING_PRIOR_MEAN) /
    (count + RATING_PRIOR_WEIGHT);
  return clamp01(bayesian / 5);
}

// Weighted Sum Model: score = Σ weight_i × criterion_i, with each criterion
// normalised to 0..1 and the weights summing to 1, so the result is itself a
// 0..1 match score. Deterministic; no AI dependency.
export function scoreMentor(
  mentor: MentorSignals,
  context: MentorContext,
  positionWeight: (index: number) => number = tagPositionWeight,
): number {
  const wantedCourses = (
    context.courseCode ? [context.courseCode] : (context.courseCodes ?? [])
  ).map((code) => code.toUpperCase());

  const criteria = {
    expertise: expertiseCriterion(
      mentor.expertise,
      context.affinity,
      positionWeight,
    ),
    course: mentor.courseCodes.some((code) =>
      wantedCourses.includes(code.toUpperCase()),
    )
      ? 1
      : 0,
    program:
      context.program &&
      mentor.program.toLowerCase() === context.program.toLowerCase()
        ? 1
        : 0,
    rating: ratingCriterion(mentor.ratingAvg, mentor.ratingCount),
    capacity: mentor.freeSlots > 0 ? 1 : 0,
    response:
      mentor.responseHours === null
        ? RESPONSE_NEUTRAL
        : clamp01(1 - mentor.responseHours / RESPONSE_SPEED_HOURS),
  };

  let score = 0;
  for (const key of Object.keys(MENTOR_WEIGHTS) as (keyof typeof criteria)[]) {
    score += MENTOR_WEIGHTS[key] * criteria[key];
  }
  return Math.round(clamp01(score) * 1000) / 1000;
}

// The WSM score is already on the shared 0..1 scale the content feeds report;
// this only bounds it for the API.
export function mentorMatchScore(score: number): number {
  return Math.round(clamp01(score) * 1000) / 1000;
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
