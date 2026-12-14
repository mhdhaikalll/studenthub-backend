import type { BadgeCategory, MentoringBadgeAudience } from '@prisma/client';

/**
 * Every badge StudentHub can award. Change record:
 * docs/changes/2026-12-09-general-badges.md
 *
 * Rule for new badges: a badge is earned when other students found your
 * contribution useful (distinct people, never yourself, content still visible),
 * never for raw volume of your own activity. Volume badges reward spam.
 *
 * `metric` names the counter in BadgeCountersService that progress reads, and
 * `target` is the threshold. Mentoring thresholds are applied by
 * `badgeCodesFor` (mentoring.util.ts); badges.catalogue.spec.ts pins the two
 * against each other.
 */

/** Net upvotes from other students on one visible discussion. */
export const USEFUL_QUESTION_SCORE = 5;
/** Distinct other students who downloaded one visible resource. */
export const SHARED_RESOURCE_DOWNLOADERS = 5;

export type BadgeMetric =
  | 'acceptedRequests'
  | 'sessionsHeld'
  | 'completedMentorships'
  | 'goalsAchieved'
  | 'menteeSessionsHeld'
  | 'menteeProgramsCompleted'
  | 'bestQuestionScore'
  | 'bestResourceDownloaders';

export interface BadgeDefinition {
  code: string;
  category: BadgeCategory;
  /** Mentoring only; null for other categories. */
  audience: MentoringBadgeAudience | null;
  label: string;
  description: string;
  /** Null when the rule is not a single count (e.g. a rating average). */
  metric: BadgeMetric | null;
  target: number | null;
}

export const BADGE_CATALOGUE: readonly BadgeDefinition[] = [
  // ── Mentoring (unchanged from the former MENTORING catalogue) ──────────────
  {
    code: 'MENTOR_FIRST_MENTEE',
    category: 'MENTORING',
    audience: 'MENTOR',
    label: 'First mentee',
    description: 'Accepted a first mentoring request',
    metric: 'acceptedRequests',
    target: 1,
  },
  {
    code: 'MENTOR_TEN_SESSIONS',
    category: 'MENTORING',
    audience: 'MENTOR',
    label: 'Ten sessions',
    description: 'Held ten completed mentoring sessions',
    metric: 'sessionsHeld',
    target: 10,
  },
  {
    code: 'MENTOR_FIVE_COMPLETED',
    category: 'MENTORING',
    audience: 'MENTOR',
    label: 'Five programs',
    description: 'Completed five mentoring programs',
    metric: 'completedMentorships',
    target: 5,
  },
  {
    code: 'MENTOR_TOP_RATED',
    category: 'MENTORING',
    audience: 'MENTOR',
    label: 'Top rated',
    description: 'Rated 4.5 or higher by at least three mentees',
    metric: null,
    target: null,
  },
  {
    code: 'MENTEE_GOAL_ACHIEVED',
    category: 'MENTORING',
    audience: 'MENTEE',
    label: 'Goal achieved',
    description: 'Achieved a mentoring goal',
    metric: 'goalsAchieved',
    target: 1,
  },
  {
    code: 'MENTEE_CONSISTENT_LEARNER',
    category: 'MENTORING',
    audience: 'MENTEE',
    label: 'Consistent learner',
    description: 'Completed five mentoring sessions',
    metric: 'menteeSessionsHeld',
    target: 5,
  },
  {
    code: 'MENTEE_FIRST_PROGRAM',
    category: 'MENTORING',
    audience: 'MENTEE',
    label: 'First program',
    description: 'Completed a mentoring program',
    metric: 'menteeProgramsCompleted',
    target: 1,
  },
  // ── Discussions ──────────────────────────────────────────────────────────
  {
    code: 'USEFUL_QUESTION',
    category: 'DISCUSSIONS',
    audience: null,
    label: 'Useful question',
    description: `A discussion of yours reached +${USEFUL_QUESTION_SCORE} from other students`,
    metric: 'bestQuestionScore',
    target: USEFUL_QUESTION_SCORE,
  },
  // ── Resources ────────────────────────────────────────────────────────────
  {
    code: 'SHARED_RESOURCE',
    category: 'RESOURCES',
    audience: null,
    label: 'Shared resource',
    description: `A resource you shared was downloaded by ${SHARED_RESOURCE_DOWNLOADERS} other students`,
    metric: 'bestResourceDownloaders',
    target: SHARED_RESOURCE_DOWNLOADERS,
  },
];

/** Mentoring badges are permanent; content badges follow their content. */
export function isRevocable(category: BadgeCategory): boolean {
  return category !== 'MENTORING';
}

export function definitionOf(code: string): BadgeDefinition | undefined {
  return BADGE_CATALOGUE.find((entry) => entry.code === code);
}
