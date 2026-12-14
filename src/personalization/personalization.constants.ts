export const AFFINITY_TAG_LIMIT = 50;
export const AFFINITY_READ_LIMIT = 50;
export const AFFINITY_CACHE_TTL_MS = 120_000;
export const HALF_LIFE_DAYS = 30;
export const RECENCY_FLOOR = 0.25;
export const TAG_SCORE_WEIGHT = 0.85;
export const QUALITY_WEIGHT = 0.15;
// Inside the quality term: engagement is sparse and often zero, so item freshness
// breaks the ties it leaves and stops old popular rows from crowding the feed.
export const QUALITY_ENGAGEMENT_SHARE = 0.7;
export const QUALITY_FRESHNESS_SHARE = 0.3;
export const RELEVANCE_CANDIDATE_WINDOW = 300;
// How many strong affinity tags seed the SQL tag prefilter.
export const CANDIDATE_TAG_LIMIT = 20;
export const TAG_POSITION_FALLOFF = 0.25;

export const AFFINITY_CACHE_PREFIX = 'personalization:affinity:';

export const SIGNAL_WEIGHTS = {
  interest: 1.0,
  authoredDiscussion: 0.6,
  authoredResource: 0.6,
  upvote: 0.5,
  downvote: -0.5,
  bookmark: 0.7,
  download: 0.5,
  workspace: 0.4,
  expertise: 0.4,
} as const;
