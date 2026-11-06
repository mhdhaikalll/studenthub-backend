import { personalizedFeed } from './personalized-feed';
import { PersonalizationService } from './personalization.service';
import { PrismaService } from '../prisma/prisma.service';

// The feed must order by tag affinity, not by the order the source returned, and
// must report the catalog count rather than the window size.
type Row = { id: string; tags: string[]; createdAt: Date };

const row = (id: string, tags: string[], createdAt: Date): Row => ({
  id,
  tags,
  createdAt,
});

function harness(rows: Row[], total = rows.length) {
  const service = new PersonalizationService({} as PrismaService);
  const sources = {
    total: jest.fn<Promise<number>, []>().mockResolvedValue(total),
    matched: jest.fn<Promise<Row[]>, [number]>().mockResolvedValue(rows),
    recent: jest
      .fn<Promise<Row[]>, [number, string[]]>()
      .mockResolvedValue(rows),
    engagement: jest.fn<number, [Row]>().mockReturnValue(0),
  };
  return { service, sources };
}

describe('personalizedFeed', () => {
  const now = new Date('2026-10-29T00:00:00Z');

  it('orders by affinity score, highest first', async () => {
    const { service, sources } = harness([
      row('unrelated', ['gardening'], now),
      row('weak', ['devops'], new Date(now.getTime() - 1000)),
      row('strong', ['web-dev'], new Date(now.getTime() - 5000)),
    ]);

    const { items } = await personalizedFeed({
      personalization: service,
      affinity: new Map([
        ['web-dev', 1],
        ['devops', 0.2],
      ]),
      sources,
      page: 1,
      limit: 10,
    });

    expect(items.map((item) => item.id)).toEqual([
      'strong',
      'weak',
      'unrelated',
    ]);
    expect(items[0].matchScore ?? 0).toBeGreaterThan(items[1].matchScore ?? 0);
  });

  it('reports the catalog total, not the scored window size', async () => {
    const { service, sources } = harness([row('a', ['web-dev'], now)], 900);

    const { meta } = await personalizedFeed({
      personalization: service,
      affinity: new Map([['web-dev', 1]]),
      sources,
      page: 1,
      limit: 20,
    });

    expect(meta.total).toBe(900);
    expect(meta.totalPages).toBe(45);
    expect(meta.truncated).toBe(true);
  });

  it('continues the same ranking across pages', async () => {
    const rows = Array.from({ length: 25 }, (_, index) =>
      row(`i${index}`, ['web-dev'], new Date(now.getTime() - index * 1000)),
    );
    const { service, sources } = harness(rows);
    const affinity = new Map([['web-dev', 1]]);

    const first = await personalizedFeed({
      personalization: service,
      affinity,
      sources,
      page: 1,
      limit: 10,
    });
    const second = await personalizedFeed({
      personalization: service,
      affinity,
      sources,
      page: 2,
      limit: 10,
    });

    expect(first.items.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, index) => `i${index}`),
    );
    expect(second.items[0].id).toBe('i10');
  });

  it('falls back to the recency order when every score ties', async () => {
    const { service, sources } = harness([
      row('old', [], new Date(now.getTime() - 10_000)),
      row('new', [], now),
    ]);

    const { items } = await personalizedFeed({
      personalization: service,
      affinity: new Map([['web-dev', 1]]),
      sources,
      page: 1,
      limit: 10,
    });

    expect(items.map((item) => item.id)).toEqual(['new', 'old']);
  });
});
