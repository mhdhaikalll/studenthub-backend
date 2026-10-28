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
    });
  });

  it('returns an empty page past the window with correct meta', () => {
    const { items, meta } = new PersonalizationService(
      {} as PrismaService,
    ).paginate(ranked, 9, 10);
    expect(items).toEqual([]);
    expect(meta.total).toBe(25);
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
    });
  });
});
