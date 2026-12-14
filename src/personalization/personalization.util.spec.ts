import {
  buildAffinity,
  decayFactor,
  rankItems,
  scoreItem,
  scoreTags,
  tagKey,
  weightedTags,
} from './personalization.util';
import { HALF_LIFE_DAYS, RECENCY_FLOOR } from './personalization.constants';

const daysAgo = (days: number, now: Date) =>
  new Date(now.getTime() - days * 86_400_000);
const now = new Date('2026-10-29T00:00:00Z');

describe('decayFactor', () => {
  it('is 1 at age 0 and never below the floor', () => {
    expect(decayFactor(0)).toBe(1);
    expect(decayFactor(HALF_LIFE_DAYS)).toBeCloseTo(0.625, 5);
    expect(decayFactor(100_000)).toBeCloseTo(RECENCY_FLOOR, 5);
  });
});

describe('tagKey', () => {
  it('reduces #web-dev and web-dev to the same key', () => {
    expect(tagKey('#Web-Dev')).toBe(tagKey('web-dev'));
    expect(tagKey('Web Dev')).toBe('web-dev');
  });
});

describe('weightedTags', () => {
  it('weights the first tag above the last and dedupes within a row', () => {
    const tags = weightedTags(['web-dev', 'web-dev', 'devops']);
    expect(tags.map((tag) => tag.key)).toEqual(['web-dev', 'devops']);
    expect(tags[0].weight).toBeGreaterThan(tags[1].weight);
  });
});

describe('buildAffinity', () => {
  const interests = (tags: string[]) => ({
    // One row, matching how the service feeds User.interest, so order is positional.
    rows: tags.length ? [{ tags, at: now }] : [],
    baseWeight: 1,
    decayed: false,
  });

  it('normalizes the strongest tag to 1', () => {
    const affinity = buildAffinity([interests(['a', 'b', 'c'])], now);
    expect(affinity.get('a')).toBe(1);
    expect(affinity.get('b')).toBeLessThan(1);
  });

  it('decays older activity but not interests', () => {
    const fresh = buildAffinity(
      [
        interests(['a']),
        { rows: [{ tags: ['b'], at: now }], baseWeight: 0.6, decayed: true },
      ],
      now,
    );
    const old = buildAffinity(
      [
        interests(['a']),
        {
          rows: [{ tags: ['b'], at: daysAgo(HALF_LIFE_DAYS, now) }],
          baseWeight: 0.6,
          decayed: true,
        },
      ],
      now,
    );
    expect(fresh.get('b')).toBeGreaterThan(old.get('b') as number);
  });

  it('drops a tag whose only signal is a downvote', () => {
    const affinity = buildAffinity(
      [
        interests(['a']),
        {
          rows: [{ tags: ['spam'], at: now }],
          baseWeight: -0.5,
          decayed: true,
        },
      ],
      now,
    );
    expect(affinity.has('spam')).toBe(false);
    expect(affinity.get('a')).toBe(1);
  });

  it('returns an empty map when nothing is positive', () => {
    expect(
      buildAffinity(
        [{ rows: [{ tags: ['x'], at: now }], baseWeight: -0.5, decayed: true }],
        now,
      ).size,
    ).toBe(0);
  });

  it('is order independent', () => {
    const first = buildAffinity([interests(['a']), interests(['b'])], now);
    const second = buildAffinity([interests(['b']), interests(['a'])], now);
    expect([...first.entries()]).toEqual([...second.entries()]);
  });
});

describe('scoreTags', () => {
  it('weights the first tag more and caps at 1', () => {
    const affinity = new Map([['web-dev', 1]]);
    expect(scoreTags(['web-dev'], affinity)).toBe(1);
    expect(scoreTags(['web-dev', 'web-dev'], affinity)).toBe(1);
    expect(scoreTags(['x', 'web-dev'], affinity)).toBeCloseTo(0.8, 5);
  });
});

describe('scoreItem', () => {
  const item = { id: 'i1', tags: ['web-dev'], createdAt: now };

  // A brand-new item has freshness 1, so quality = 0.7 * squash(e) + 0.3.
  it('splits 0.85 tags and 0.15 quality', () => {
    expect(scoreItem(item, new Map([['web-dev', 1]]), 0, now)).toBe(0.895);
    // 0.15 * (0.7 * 0.9 + 0.3) = 0.1395
    expect(scoreItem(item, new Map(), 9, now)).toBeCloseTo(0.1395, 2);
  });

  it('ignores negative engagement', () => {
    expect(scoreItem(item, new Map(), -5, now)).toBe(0.045);
  });

  it('breaks ties between equal-engagement items by freshness', () => {
    const old = {
      ...item,
      createdAt: new Date(now.getTime() - 60 * 86_400_000),
    };
    const affinity = new Map([['web-dev', 1]]);
    expect(scoreItem(item, affinity, 0, now)).toBeGreaterThan(
      scoreItem(old, affinity, 0, now),
    );
  });

  it('never lets freshness decay below the recency floor', () => {
    const ancient = {
      ...item,
      createdAt: new Date(now.getTime() - 3650 * 86_400_000),
    };
    // 0.15 * 0.3 * 0.25 = 0.011
    expect(scoreItem(ancient, new Map(), 0, now)).toBeCloseTo(0.011, 3);
  });
});

describe('rankItems', () => {
  it('is a total order: score, then createdAt, then id', () => {
    const items = [
      { id: 'b', tags: ['web-dev'], createdAt: now },
      { id: 'a', tags: ['web-dev'], createdAt: now },
      { id: 'c', tags: ['other'], createdAt: new Date(now.getTime() + 1000) },
    ];
    expect(
      rankItems(items, new Map([['web-dev', 1]]), () => 0).map(
        (r) => r.item.id,
      ),
    ).toEqual(['a', 'b', 'c']);
  });
});
