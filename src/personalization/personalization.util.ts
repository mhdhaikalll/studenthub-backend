import { normalizeTag } from '../common/tags';
import {
  HALF_LIFE_DAYS,
  QUALITY_ENGAGEMENT_SHARE,
  QUALITY_FRESHNESS_SHARE,
  QUALITY_WEIGHT,
  RECENCY_FLOOR,
  TAG_POSITION_FALLOFF,
  TAG_SCORE_WEIGHT,
} from './personalization.constants';
import {
  AffinityMap,
  RankedItem,
  ScorableItem,
  SortableRow,
  TaggedRow,
} from './personalization.types';

// '#Web Dev' and 'web-dev' must collide, so interests and content tags interoperate.
export function tagKey(tag: string): string {
  return normalizeTag(tag);
}

export function decayFactor(ageDays: number): number {
  return (
    RECENCY_FLOOR +
    (1 - RECENCY_FLOOR) * Math.pow(0.5, ageDays / HALF_LIFE_DAYS)
  );
}

export function tagPositionWeight(index: number): number {
  return 1 / (1 + TAG_POSITION_FALLOFF * index);
}

export function weightedTags(
  tags: string[],
): { key: string; weight: number }[] {
  const seen = new Set<string>();
  const result: { key: string; weight: number }[] = [];

  tags.forEach((tag, index) => {
    const key = tagKey(tag);
    // Duplicates inside one row must not count twice.
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    result.push({ key, weight: tagPositionWeight(index) });
  });

  return result;
}

export interface Signal {
  rows: TaggedRow[];
  baseWeight: number;
  decayed: boolean;
}

export function buildAffinity(
  signals: Signal[],
  now = new Date(),
): AffinityMap {
  const totals = new Map<string, number>();

  for (const signal of signals) {
    for (const row of signal.rows) {
      const factor = signal.decayed
        ? decayFactor((now.getTime() - row.at.getTime()) / 86_400_000)
        : 1;
      for (const tag of weightedTags(row.tags)) {
        const delta = signal.baseWeight * tag.weight * factor;
        totals.set(tag.key, (totals.get(tag.key) ?? 0) + delta);
      }
    }
  }

  // Non-positive totals are dropped, so downvotes can never push a positive below zero.
  const positive = [...totals.entries()].filter(([, weight]) => weight > 0);
  if (!positive.length) {
    return new Map();
  }

  const strongest = Math.max(...positive.map(([, weight]) => weight));
  return new Map(
    positive
      .map(([key, weight]) => [key, weight / strongest] as [string, number])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  );
}

export function scoreTags(tags: string[], affinity: AffinityMap): number {
  let total = 0;
  for (const tag of weightedTags(tags)) {
    total += (affinity.get(tag.key) ?? 0) * tag.weight;
  }
  return Math.min(1, total);
}

// Single-tag lookup for callers that already drive their own loop.
export function tagAffinity(tag: string, affinity: AffinityMap): number {
  const key = tagKey(tag);
  return key ? (affinity.get(key) ?? 0) : 0;
}

// Affinity keys in descending strength, capped for scorer inputs (mentors).
export function topAffinityTags(
  affinity: AffinityMap,
  limit: number,
): string[] {
  return [...affinity.keys()].slice(0, limit);
}

export function squash(engagement: number): number {
  return engagement / (engagement + 1);
}

export function scoreItem(
  item: ScorableItem,
  affinity: AffinityMap,
  engagement: number,
  now = new Date(),
): number {
  const tagScore = scoreTags(item.tags, affinity);
  const ageDays = Math.max(
    0,
    (now.getTime() - item.createdAt.getTime()) / 86_400_000,
  );
  const quality =
    QUALITY_ENGAGEMENT_SHARE * squash(Math.max(0, engagement)) +
    QUALITY_FRESHNESS_SHARE * decayFactor(ageDays);
  return (
    Math.round(
      (TAG_SCORE_WEIGHT * tagScore + QUALITY_WEIGHT * quality) * 1000,
    ) / 1000
  );
}

// Total order: score desc, createdAt desc, id asc.
export function compareRanked<T extends SortableRow>(
  a: RankedItem<T>,
  b: RankedItem<T>,
): number {
  return (
    b.score - a.score ||
    b.item.createdAt.getTime() - a.item.createdAt.getTime() ||
    a.item.id.localeCompare(b.item.id)
  );
}

export function rankItems<T extends ScorableItem>(
  items: T[],
  affinity: AffinityMap,
  engagement: (item: T) => number,
  now = new Date(),
): RankedItem<T>[] {
  return items
    .map((item) => ({
      item,
      score: scoreItem(item, affinity, engagement(item), now),
    }))
    .sort(compareRanked);
}

// Mentors carry their own scorer but share the tie-break order.
export function rankBy<T extends SortableRow>(
  items: T[],
  score: (item: T) => number,
): RankedItem<T>[] {
  return items
    .map((item) => ({ item, score: score(item) }))
    .sort(compareRanked);
}
