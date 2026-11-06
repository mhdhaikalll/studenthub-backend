export const MENTORING_TIMEZONE = 'Asia/Kuala_Lumpur';

export const MAX_MENTEES_LIMIT = 3;
export const MAX_EXPERTISE_TAGS = 5;
export const MIN_LEAD_MINUTES = 30;
export const REQUEST_TTL_DAYS = 7;
export const DECLINE_COOLDOWN_DAYS = 7;
export const MAX_PENDING_REQUESTS = 5;
export const MIN_SESSION_MINUTES = 15;
export const MAX_SESSION_MINUTES = 480;
export const SIMILAR_SESSION_WINDOW_HOURS = 8;
export const REVIEW_MIN = 1;
export const REVIEW_MAX = 5;
export const DEFAULT_AVAILABILITY_DAYS = 14;
export const MAX_AVAILABILITY_DAYS = 31;
export const REMINDER_24H_MS = 24 * 60 * 60 * 1000;
export const REMINDER_1H_MS = 60 * 60 * 1000;

// How often reminders and proposal expiry are swept, whether BullMQ or the
// no-Redis interval drives it. Both schedulers must agree.
export const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
export const MENTORING_QUEUE = 'mentoring';

export const MENTOR_WEIGHTS = {
  expertise: 3,
  course: 2,
  program: 1,
  rating: 1,
  capacity: 0.5,
  response: 1,
} as const;

export const RESPONSE_SPEED_HOURS = 72;

export const BADGE_CATALOGUE = [
  {
    code: 'MENTOR_FIRST_MENTEE',
    audience: 'MENTOR',
    label: 'First mentee',
    description: 'Accepted a first mentoring request',
  },
  {
    code: 'MENTOR_TEN_SESSIONS',
    audience: 'MENTOR',
    label: 'Ten sessions',
    description: 'Held ten completed mentoring sessions',
  },
  {
    code: 'MENTOR_FIVE_COMPLETED',
    audience: 'MENTOR',
    label: 'Five programs',
    description: 'Completed five mentoring programs',
  },
  {
    code: 'MENTOR_TOP_RATED',
    audience: 'MENTOR',
    label: 'Top rated',
    description: 'Rated 4.5 or higher by at least three mentees',
  },
  {
    code: 'MENTEE_GOAL_ACHIEVED',
    audience: 'MENTEE',
    label: 'Goal achieved',
    description: 'Achieved a mentoring goal',
  },
  {
    code: 'MENTEE_CONSISTENT_LEARNER',
    audience: 'MENTEE',
    label: 'Consistent learner',
    description: 'Completed five mentoring sessions',
  },
  {
    code: 'MENTEE_FIRST_PROGRAM',
    audience: 'MENTEE',
    label: 'First program',
    description: 'Completed a mentoring program',
  },
] as const;
