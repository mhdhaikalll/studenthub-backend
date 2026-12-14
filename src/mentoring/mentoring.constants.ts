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

// Weighted Sum Model: every criterion is normalised to 0..1 and the weights sum
// to 1, so a mentor's score is itself on the shared 0..1 scale.
export const MENTOR_WEIGHTS = {
  expertise: 0.35,
  course: 0.25,
  program: 0.12,
  rating: 0.12,
  capacity: 0.05,
  response: 0.11,
} as const;

export const RESPONSE_SPEED_HOURS = 72;

// Bayesian rating: a mentor with few reviews is pulled toward the prior, so one
// 5-star review cannot match a long record, and "no reviews" is neutral (0.7)
// rather than zero. `RATING_PRIOR_WEIGHT` is the number of virtual reviews.
export const RATING_PRIOR_MEAN = 3.5;
export const RATING_PRIOR_WEIGHT = 5;
// Unknown response time is neutral rather than penalised.
export const RESPONSE_NEUTRAL = 0.5;

// The badge catalogue moved to src/badges/badges.catalogue.ts (2026-12-09).
