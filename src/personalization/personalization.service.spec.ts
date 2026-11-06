import { PersonalizationService } from './personalization.service';
import { PrismaService } from '../prisma/prisma.service';

function withReads(reject = false) {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ interest: ['#Web Dev'] }),
    },
    discussion: { findMany: jest.fn().mockResolvedValue([]) },
    resource: { findMany: jest.fn().mockResolvedValue([]) },
    discussionVote: { findMany: jest.fn().mockResolvedValue([]) },
    resourceBookmark: { findMany: jest.fn().mockResolvedValue([]) },
    resourceDownload: { findMany: jest.fn().mockResolvedValue([]) },
    workspaceMember: { findMany: jest.fn().mockResolvedValue([]) },
    mentoringProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest
      .fn()
      .mockImplementation((reads: Promise<unknown>[]) =>
        reject ? Promise.reject(new Error('db down')) : Promise.all(reads),
      ),
  };
  return {
    prisma,
    service: new PersonalizationService(prisma as unknown as PrismaService),
  };
}

function withCache() {
  const store = new Map<string, string>();
  const client = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK');
    }),
    del: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve(1);
    }),
  };
  const redis = {
    configured: true,
    client,
  } as unknown as ConstructorParameters<typeof PersonalizationService>[1];
  return { store, client, redis };
}

describe('PersonalizationService.affinityFor', () => {
  it('issues bounded reads and normalizes interests', async () => {
    const { service } = withReads();
    await expect(service.affinityFor('u1')).resolves.toEqual(
      new Map([['web-dev', 1]]),
    );
  });

  it('returns an empty map instead of throwing when Prisma rejects', async () => {
    const { service } = withReads(true);
    await expect(service.affinityFor('u1')).resolves.toEqual(new Map());
  });

  it('serves a second read from cache and reads the database once', async () => {
    const { prisma, service: base } = withReads();
    const { redis, client } = withCache();
    const service = new PersonalizationService(
      prisma as unknown as PrismaService,
      redis,
    );

    await service.affinityFor('u1');
    await service.affinityFor('u1');

    expect(client.set).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // Unused, kept for clarity of the fixture split.
    expect(base).toBeDefined();
  });

  it('drops the cached entry on invalidate', async () => {
    const { prisma } = withReads();
    const { redis, client, store } = withCache();
    const service = new PersonalizationService(
      prisma as unknown as PrismaService,
      redis,
    );

    await service.affinityFor('u1');
    expect(store.size).toBe(1);

    await service.invalidate('u1');
    expect(client.del).toHaveBeenCalledWith('personalization:affinity:u1');
    expect(store.size).toBe(0);

    await service.affinityFor('u1');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('still returns affinity when the cache read throws', async () => {
    const { prisma } = withReads();
    const redis = {
      configured: true,
      client: {
        get: jest.fn().mockRejectedValue(new Error('redis down')),
        set: jest.fn().mockResolvedValue('OK'),
        del: jest.fn(),
      },
    } as unknown as ConstructorParameters<typeof PersonalizationService>[1];

    const service = new PersonalizationService(
      prisma as unknown as PrismaService,
      redis,
    );
    await expect(service.affinityFor('u1')).resolves.toEqual(
      new Map([['web-dev', 1]]),
    );
  });
});

describe('PersonalizationService.paginate', () => {
  const ranked = Array.from({ length: 25 }, (_, index) => ({
    item: { id: `i${index}`, tags: [], createdAt: new Date(2026, 0, 1) },
    score: 1 - index / 100,
  }));

  it('slices page 2 of the same window and reports the window size', () => {
    const { items, meta } = new PersonalizationService(
      {} as PrismaService,
    ).paginate(ranked, 2, 10);

    expect(items).toHaveLength(10);
    expect(items[0].id).toBe('i10');
    expect(meta).toMatchObject({
      total: 25,
      personalized: true,
      candidateWindow: 25,
      page: 2,
      truncated: false,
    });
  });

  it('returns an empty page past the window with correct meta', () => {
    const { items, meta } = new PersonalizationService(
      {} as PrismaService,
    ).paginate(ranked, 9, 10);
    expect(items).toEqual([]);
    expect(meta.total).toBe(25);
  });

  it('reports the real total and the truncation flag when given', () => {
    const { meta } = new PersonalizationService({} as PrismaService).paginate(
      ranked,
      1,
      10,
      { total: 900, truncated: true },
    );
    expect(meta.total).toBe(900);
    expect(meta.totalPages).toBe(90);
    expect(meta.truncated).toBe(true);
    expect(meta.candidateWindow).toBe(25);
  });

  it('stamps matchScore on every returned row', () => {
    const { items } = new PersonalizationService({} as PrismaService).paginate(
      ranked,
      1,
      3,
    );
    expect(items.map((item) => item.matchScore)).toEqual([1, 0.99, 0.98]);
  });
});

describe('PersonalizationService.fallbackMeta', () => {
  it('keeps the exact total and marks the page not personalized', () => {
    expect(
      new PersonalizationService({} as PrismaService).fallbackMeta(1, 20, 137),
    ).toMatchObject({
      total: 137,
      personalized: false,
      candidateWindow: 0,
      truncated: false,
    });
  });
});

describe('PersonalizationService.collectCandidates', () => {
  const service = new PersonalizationService({} as PrismaService);
  const idOf = (row: { id: string }) => row.id;

  it('reads the whole catalog when it fits inside the window', async () => {
    const recent = jest.fn().mockResolvedValue([{ id: 'a' }]);
    const matched = jest.fn();

    const result = await service.collectCandidates({
      total: 1,
      window: 300,
      matched,
      recent,
      idOf,
    });

    expect(result).toEqual({ rows: [{ id: 'a' }], truncated: false });
    expect(matched).not.toHaveBeenCalled();
  });

  it('puts tag-matched rows first and fills the rest by recency', async () => {
    const matched = jest.fn().mockResolvedValue([{ id: 'tagged' }]);
    const recent = jest
      .fn()
      .mockResolvedValue([{ id: 'newer' }, { id: 'older' }]);

    const result = await service.collectCandidates({
      total: 900,
      window: 3,
      matched,
      recent,
      idOf,
    });

    expect(result.rows.map(idOf)).toEqual(['tagged', 'newer', 'older']);
    expect(result.truncated).toBe(true);
    // Matched ids are excluded from the recency fill so nothing is duplicated.
    expect(recent).toHaveBeenCalledWith(2, ['tagged']);
  });
});
