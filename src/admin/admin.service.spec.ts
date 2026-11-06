import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { StorageDisk } from '@nestjs/storage';
import { AdminService } from './admin.service';

interface UpdateArgs {
  data: Record<string, unknown>;
}

// Reads the data payload of the last user.update call without an `any` cast.
function updatedData(update: jest.Mock): Record<string, unknown> {
  const calls = update.mock.calls as [UpdateArgs][];
  return calls[calls.length - 1][0].data;
}

function build({
  admins = 2,
  targetRole = Role.ADMIN,
}: { admins?: number; targetRole?: Role } = {}) {
  const update = jest.fn().mockResolvedValue({ id: 'target', role: 'STUDENT' });
  const findMany = jest.fn().mockResolvedValue([]);

  const prisma = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'target', role: targetRole }),
      count: jest.fn().mockResolvedValue(admins),
      findMany,
      update,
    },
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  } as unknown as PrismaService;

  const redis = {
    client: null,
    configured: false,
    ping: jest.fn(),
  } as unknown as RedisService;
  const storage = {
    exists: jest.fn().mockResolvedValue(false),
  } as unknown as StorageDisk;
  const queue = {
    getJobCounts: jest.fn().mockResolvedValue({ waiting: 0 }),
  } as unknown as Queue;

  return {
    service: new AdminService(prisma, redis, storage, queue),
    update,
    findMany,
    storage,
    queue,
    redis,
  };
}

describe('AdminService.updateUser', () => {
  it('refuses to demote the last admin', async () => {
    const { service, update } = build({ admins: 1 });
    await expect(
      service.updateUser('target', 'other', { role: Role.STUDENT }),
    ).rejects.toThrow(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('refuses self-demotion even when other admins exist', async () => {
    const { service } = build({ admins: 2 });
    await expect(
      service.updateUser('target', 'target', { role: Role.STUDENT }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows demotion when another admin remains', async () => {
    const { service, update } = build({ admins: 2 });
    await service.updateUser('target', 'someone-else', { role: Role.STUDENT });
    expect(update).toHaveBeenCalled();
  });

  it('allows promoting a student to admin', async () => {
    const { service, update } = build({ targetRole: Role.STUDENT });
    await service.updateUser('target', 'admin', { role: Role.ADMIN });
    expect(update).toHaveBeenCalled();
    expect(updatedData(update).role).toBe(Role.ADMIN);
  });

  it('revokes issued tokens when the role changes', async () => {
    const { service, update } = build({ targetRole: Role.STUDENT });
    await service.updateUser('target', 'admin', { role: Role.ADMIN });
    expect(updatedData(update).tokenVersion).toEqual({ increment: 1 });
  });

  it('does not revoke tokens when only verification is granted', async () => {
    const { service, update } = build({ targetRole: Role.STUDENT });
    await service.updateUser('target', 'admin', { isEmailVerified: true });
    expect(update).toHaveBeenCalled();
    expect(updatedData(update)).not.toHaveProperty('tokenVersion');
  });

  it('404s for a missing user', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(service.updateUser('ghost', 'admin', {})).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('AdminService.health', () => {
  it('reports dependency state and never leaks secrets', async () => {
    const { service } = build();
    const health = await service.health();
    expect(health.status).toBe('ok');
    expect(health.checks).toEqual({
      database: 'up',
      redis: 'not-configured',
      storage: 'up',
    });
    expect(JSON.stringify(health)).not.toMatch(
      /DATABASE_URL|JWT_SECRET|password/i,
    );
  });

  it('degrades when the database probe fails', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.$queryRaw as jest.Mock).mockRejectedValue(
      new Error('postgresql://user:secret@host/db'),
    );

    const health = await service.health();
    expect(health.status).toBe('degraded');
    expect(health.checks.database).toBe('Error');
    expect(JSON.stringify(health)).not.toContain('secret');
  });

  it('reports storage separately without failing overall status', async () => {
    const { service, storage } = build();
    (storage.exists as jest.Mock).mockRejectedValue(new Error('EACCES'));

    const health = await service.health();
    expect(health.status).toBe('ok');
    expect(health.checks.storage).toBe('Error');
  });

  it('probes Redis when it is configured', async () => {
    const { service, redis } = build();
    const mock = redis as unknown as { configured: boolean; ping: jest.Mock };
    mock.configured = true;

    const health = await service.health();
    expect(health.checks.redis).toBe('up');
    expect(mock.ping).toHaveBeenCalled();
  });

  it('reports a hung dependency as down instead of hanging', async () => {
    jest.useFakeTimers();
    const { service, storage } = build();
    (storage.exists as jest.Mock).mockReturnValue(new Promise(() => undefined));

    const pending = service.health();
    await jest.advanceTimersByTimeAsync(2_000);
    const health = await pending;

    expect(health.checks.storage).toBe('TimeoutError');
    expect(health.status).toBe('ok');
    jest.useRealTimers();
  });
});

describe('AdminService.metrics', () => {
  it('reports queue depth and process signals', async () => {
    const { service, queue } = build();
    (queue.getJobCounts as jest.Mock).mockResolvedValue({
      waiting: 2,
      failed: 1,
    });

    const metrics = await service.metrics();
    expect(metrics.queue).toEqual({ waiting: 2, failed: 1 });
    expect(metrics.eventLoopLagMs).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(metrics.cpuPercent)).toBe(true);
  });

  it('returns null queue counts when BullMQ is not registered', async () => {
    const { service } = build();
    (service as unknown as { queue: undefined }).queue = undefined;
    await expect(service.metrics()).resolves.toMatchObject({ queue: null });
  });
});

describe('AdminService selections', () => {
  it('never selects passwordHash or storage keys in user listings', async () => {
    const { service, findMany } = build();

    await service.users({});
    const [[args]] = findMany.mock.calls as [
      [{ select: Record<string, unknown> }],
    ];
    const select = args.select;
    expect(select).not.toHaveProperty('passwordHash');
    expect(select).not.toHaveProperty('emailVerificationToken');
  });
});
