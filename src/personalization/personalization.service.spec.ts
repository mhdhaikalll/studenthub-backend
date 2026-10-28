import { PersonalizationService } from './personalization.service';
import { PrismaService } from '../prisma/prisma.service';

const service = new PersonalizationService({} as PrismaService);

describe('PersonalizationService.tagScore', () => {
  it('weights the first tag most strongly and caps at 1', () => {
    const affinity = new Map([['web-dev', 1]]);
    expect(service.tagScore(['web-dev'], affinity)).toBe(1);
    expect(service.tagScore(['web-dev', 'web-dev'], affinity)).toBe(1);
    expect(service.tagScore(['other', 'web-dev'], affinity)).toBeCloseTo(
      0.8,
      5,
    );
  });

  it('matches interests stored with a leading #', () => {
    const affinity = new Map([['devops', 1]]);
    expect(service.tagScore(['devops'], affinity)).toBe(1);
  });

  it('scores unknown tags at zero', () => {
    expect(service.tagScore([], new Map())).toBe(0);
    expect(service.tagScore(['nope'], new Map([['devops', 1]]))).toBe(0);
  });
});

describe('PersonalizationService.rank', () => {
  const created = (day: number) => new Date(Date.UTC(2026, 0, day));

  it('orders by score, then newest, then id', () => {
    const affinity = new Map([['web-dev', 1]]);
    const items = [
      { id: 'b', tags: ['web-dev'], createdAt: created(1) },
      { id: 'a', tags: ['web-dev'], createdAt: created(1) },
      { id: 'c', tags: ['unrelated'], createdAt: created(9) },
    ];

    const ranked = service.rank(items, affinity, () => 0);
    expect(ranked.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('breaks ties on engagement quality', () => {
    const affinity = new Map([['web-dev', 1]]);
    const items = [
      { id: 'low', tags: ['web-dev'], createdAt: created(1) },
      { id: 'high', tags: ['web-dev'], createdAt: created(1) },
    ];

    const ranked = service.rank(items, affinity, (item) =>
      item.id === 'high' ? 9 : 0,
    );
    expect(ranked[0].id).toBe('high');
    expect(ranked[0].matchScore).toBeGreaterThan(ranked[1].matchScore);
  });
});
