import { DEFAULT_RANDOM_SEED } from './counts';

// mulberry32: 32-bit, fast, and good enough to make seeded data look organic.
// Deterministic on purpose — the same SEED_RANDOM_SEED always produces the same
// database, so a broken seed is reproducible instead of a one-off mystery.
export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  sample<T>(items: readonly T[], count: number): T[];
  shuffle<T>(items: readonly T[]): T[];
  chance(probability: number): boolean;
  weighted<T>(entries: readonly { value: T; weight: number }[]): T;
}

export function createRng(seed: number = randomSeed()): Rng {
  let state = seed >>> 0;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number) =>
    Math.floor(next() * (max - min + 1)) + min;

  const pick = <T>(items: readonly T[]): T => {
    if (!items.length) {
      throw new Error('pick() called with an empty array');
    }
    return items[int(0, items.length - 1)];
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const sample = <T>(items: readonly T[], count: number): T[] =>
    shuffle(items).slice(0, Math.max(0, Math.min(count, items.length)));

  const chance = (probability: number) => next() < probability;

  const weighted = <T>(entries: readonly { value: T; weight: number }[]): T => {
    const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = next() * total;
    for (const entry of entries) {
      roll -= entry.weight;
      if (roll <= 0) {
        return entry.value;
      }
    }
    return entries[entries.length - 1].value;
  };

  return { next, int, pick, sample, shuffle, chance, weighted };
}

export function randomSeed(): number {
  const raw = process.env.SEED_RANDOM_SEED;
  if (!raw) {
    return DEFAULT_RANDOM_SEED;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error('SEED_RANDOM_SEED must be a number');
  }
  return Math.trunc(parsed);
}
