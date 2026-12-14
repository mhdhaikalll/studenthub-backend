export const PUSH_QUEUE = 'push';
export const PUSH_JOB = 'deliver';

// Three tries spaced 5s, 10s, 20s cover a push service's brief 429/5xx without
// turning a notification into a reminder that arrives an hour late.
export const PUSH_ATTEMPTS = 3;
export const PUSH_BACKOFF_MS = 5_000;

// How long the push service holds a message for an offline device. A day-old
// "someone replied" is noise; the in-app list still has it.
export const PUSH_TTL_SECONDS = 60 * 60 * 24;

// The encrypted payload must stay under 4 KB. Bounding the text keeps any
// producer's message well inside that, whatever its length.
export const PUSH_TITLE_MAX = 120;
export const PUSH_BODY_MAX = 400;
