import { NotificationType, Prisma } from '@prisma/client';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { BadgeCountersService } from './badge-counters.service';
import { BadgesService } from './badges.service';

type Row = { code: string; revokedAt: Date | null };

function setup(
  existing: Row[] = [],
  content = { bestQuestionScore: 0, bestResourceDownloaders: 0 },
) {
  const create = jest
    .fn<Promise<unknown>, [{ data: Record<string, unknown> }]>()
    .mockResolvedValue({});
  const updateMany = jest
    .fn<
      Promise<unknown>,
      [{ where: unknown; data: { revokedAt: Date | null } }]
    >()
    .mockResolvedValue({ count: 1 });
  const prisma = {
    badge: {
      findMany: jest.fn().mockResolvedValue(existing),
      create,
      updateMany,
    },
  } as unknown as PrismaService;
  const notify = jest.fn().mockResolvedValue({});
  const counters = {
    content: jest.fn().mockResolvedValue(content),
  } as unknown as BadgeCountersService;
  const service = new BadgesService(
    prisma,
    { create: notify } as unknown as NotificationsService,
    counters,
  );
  return { service, create, updateMany, notify, prisma };
}

describe('BadgesService.sync', () => {
  it('awards a new badge once and notifies with the category type', async () => {
    const { service, create, notify } = setup();
    const result = await service.sync('u1', 'RESOURCES', ['SHARED_RESOURCE']);

    expect(result.awarded).toEqual(['SHARED_RESOURCE']);
    expect(create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1',
      code: 'SHARED_RESOURCE',
      category: 'RESOURCES',
      audience: null,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.BADGE,
        referenceId: 'SHARED_RESOURCE',
      }),
    );
  });

  it('keeps MENTORING_BADGE for mentoring badges', async () => {
    const { service, notify } = setup();
    await service.sync('u1', 'MENTORING', ['MENTOR_FIRST_MENTEE']);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: NotificationType.MENTORING_BADGE }),
    );
  });

  it('does nothing for a badge already held', async () => {
    const { service, create, updateMany, notify } = setup([
      { code: 'USEFUL_QUESTION', revokedAt: null },
    ]);
    const result = await service.sync('u1', 'DISCUSSIONS', ['USEFUL_QUESTION']);
    expect(result).toEqual({ awarded: [], restored: [], revoked: [] });
    expect(create).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('revokes a content badge that no longer qualifies', async () => {
    const { service, updateMany, notify } = setup([
      { code: 'USEFUL_QUESTION', revokedAt: null },
    ]);
    const result = await service.sync('u1', 'DISCUSSIONS', []);
    expect(result.revoked).toEqual(['USEFUL_QUESTION']);
    const [revoke] = updateMany.mock.calls[0];
    expect(revoke.where).toEqual({
      userId: 'u1',
      code: { in: ['USEFUL_QUESTION'] },
      revokedAt: null,
    });
    expect(revoke.data.revokedAt).toBeInstanceOf(Date);
    expect(notify).not.toHaveBeenCalled();
  });

  it('restores a revoked badge silently instead of awarding it again', async () => {
    const { service, create, updateMany, notify } = setup([
      { code: 'SHARED_RESOURCE', revokedAt: new Date() },
    ]);
    const result = await service.sync('u1', 'RESOURCES', ['SHARED_RESOURCE']);
    expect(result.restored).toEqual(['SHARED_RESOURCE']);
    expect(create).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', code: { in: ['SHARED_RESOURCE'] } },
      data: { revokedAt: null },
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it('never revokes a mentoring badge', async () => {
    const { service, updateMany } = setup([
      { code: 'MENTOR_TOP_RATED', revokedAt: null },
    ]);
    const result = await service.sync('u1', 'MENTORING', []);
    expect(result.revoked).toEqual([]);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('ignores codes from another category', async () => {
    const { service, create } = setup();
    await service.sync('u1', 'DISCUSSIONS', ['SHARED_RESOURCE']);
    expect(create).not.toHaveBeenCalled();
  });

  it('lets a concurrent insert win without a second notification', async () => {
    const { service, create, notify } = setup();
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      }),
    );
    const result = await service.sync('u1', 'RESOURCES', ['SHARED_RESOURCE']);
    expect(result.awarded).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('BadgesService.evaluateContent', () => {
  it('awards both content badges when both thresholds are met', async () => {
    const { service, create } = setup([], {
      bestQuestionScore: 5,
      bestResourceDownloaders: 5,
    });
    await service.evaluateContent('u1');
    const codes = create.mock.calls.map(([arg]) => arg.data.code);
    expect(codes).toEqual(['USEFUL_QUESTION', 'SHARED_RESOURCE']);
  });

  it('never throws', async () => {
    const { service, prisma } = setup();
    (prisma.badge.findMany as jest.Mock).mockRejectedValue(
      new Error('db down'),
    );
    await expect(service.evaluateContent('u1')).resolves.toBeUndefined();
  });
});
