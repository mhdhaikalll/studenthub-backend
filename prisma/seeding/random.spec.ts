import { createRng } from './random';

describe('createRng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = Array.from({ length: 20 }, () => 0).map(() =>
      createRng(42).next(),
    );
    const first = createRng(42);
    const second = createRng(42);
    const left = Array.from({ length: 50 }, () => first.next());
    const right = Array.from({ length: 50 }, () => second.next());

    expect(left).toEqual(right);
    expect(new Set(a).size).toBe(1);
  });

  it('produces a different sequence for a different seed', () => {
    const a = Array.from({ length: 20 }, () => createRng(1).next());
    const b = Array.from({ length: 20 }, () => createRng(2).next());
    expect(a).not.toEqual(b);
  });

  it('keeps int() within bounds and pick() inside the array', () => {
    const rng = createRng(7);
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(3, 9);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(9);
      expect(Number.isInteger(value)).toBe(true);
      expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    }
  });

  it('sample() never repeats an item and never exceeds the source', () => {
    const rng = createRng(11);
    const items = ['a', 'b', 'c', 'd', 'e'];
    const sampled = rng.sample(items, 3);
    expect(new Set(sampled).size).toBe(3);
    expect(rng.sample(items, 99)).toHaveLength(items.length);
  });

  it('throws on an empty pick instead of returning undefined', () => {
    expect(() => createRng(1).pick([])).toThrow('empty array');
  });

  it('respects weighted() probabilities', () => {
    const rng = createRng(3);
    let heavy = 0;
    for (let i = 0; i < 1000; i += 1) {
      if (
        rng.weighted([
          { value: 'heavy', weight: 9 },
          { value: 'light', weight: 1 },
        ]) === 'heavy'
      ) {
        heavy += 1;
      }
    }
    expect(heavy).toBeGreaterThan(800);
  });
});
