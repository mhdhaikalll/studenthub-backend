import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { StorageDisk } from '@nestjs/storage';
import { AdminService } from './admin.service';
import { SystemInfoService } from './system/system-info.service';
import { SystemInfraService } from './system/system-infra.service';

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
  deletedAt = null,
}: { admins?: number; targetRole?: Role; deletedAt?: Date | null } = {}) {
  const update = jest.fn().mockResolvedValue({ id: 'target', role: 'STUDENT' });
  const findMany = jest.fn().mockResolvedValue([]);
  const del = jest.fn().mockResolvedValue({});
  const resourceFindMany = jest.fn().mockResolvedValue([]);

  const prisma = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: 'target', role: targetRole, deletedAt }),
      count: jest.fn().mockResolvedValue(admins),
      findMany,
      update,
      delete: del,
    },
    resource: { findMany: resourceFindMany },
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  } as unknown as PrismaService;

  const redis = {
    client: null,
    configured: false,
    ping: jest.fn(),
  } as unknown as RedisService;
  const storageDelete = jest.fn().mockResolvedValue(undefined);
  const storage = {
    exists: jest.fn().mockResolvedValue(false),
    delete: storageDelete,
  } as unknown as StorageDisk;
  const queue = {
    getJobCounts: jest.fn().mockResolvedValue({ waiting: 0 }),
  } as unknown as Queue;

  return {
    service: new AdminService(
      prisma,
      redis,
      storage,
      {} as SystemInfraService,
      {} as SystemInfoService,
      queue,
    ),
    update,
    del,
    resourceFindMany,
    findMany,
    storage,
    storageDelete,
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

describe('AdminService.deleteUser', () => {
  it('soft deletes by default: anonymises, locks and revokes tokens', async () => {
    const { service, update, del } = build({ targetRole: Role.STUDENT });
    await service.deleteUser('target', 'admin');
    const data = updatedData(update);
    expect(del).not.toHaveBeenCalled();
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(data.email).toBe('deleted+target@deleted.invalid');
    expect(data.passwordHash).toBeNull();
    expect(data.isEmailVerified).toBe(false);
    expect(data.tokenVersion).toEqual({ increment: 1 });
  });

  it('hard deletes the row when asked', async () => {
    const { service, update, del } = build({ targetRole: Role.STUDENT });
    await service.deleteUser('target', 'admin', 'hard');
    expect(del).toHaveBeenCalledWith({ where: { id: 'target' } });
    expect(update).not.toHaveBeenCalled();
  });

  it('removes the stored files of a hard-deleted uploader', async () => {
    const { service, storageDelete, resourceFindMany } = build({
      targetRole: Role.STUDENT,
    });
    resourceFindMany.mockResolvedValue([
      { fileKey: 'a.pdf' },
      { fileKey: 'b.pdf' },
    ]);
    const result = await service.deleteUser('target', 'admin', 'hard');
    expect(storageDelete).toHaveBeenCalledWith('a.pdf');
    expect(storageDelete).toHaveBeenCalledWith('b.pdf');
    expect(result).toMatchObject({ orphanedFiles: [] });
  });

  it('still succeeds, and reports the key, when a file cannot be removed', async () => {
    const { service, storageDelete, resourceFindMany } = build({
      targetRole: Role.STUDENT,
    });
    resourceFindMany.mockResolvedValue([
      { fileKey: 'a.pdf' },
      { fileKey: 'b.pdf' },
    ]);
    storageDelete.mockImplementation((key: string) =>
      key === 'a.pdf'
        ? Promise.reject(new Error('s3 down'))
        : Promise.resolve(),
    );
    const result = await service.deleteUser('target', 'admin', 'hard');
    expect(result).toMatchObject({ deleted: true, orphanedFiles: ['a.pdf'] });
  });

  it('keeps stored files on a soft delete', async () => {
    const { service, storageDelete, resourceFindMany } = build({
      targetRole: Role.STUDENT,
    });
    await service.deleteUser('target', 'admin');
    expect(resourceFindMany).not.toHaveBeenCalled();
    expect(storageDelete).not.toHaveBeenCalled();
  });

  it('refuses to delete yourself', async () => {
    const { service } = build({ targetRole: Role.STUDENT });
    await expect(service.deleteUser('a', 'a')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses to delete an admin', async () => {
    const { service, del } = build({ targetRole: Role.ADMIN });
    await expect(service.deleteUser('target', 'admin', 'hard')).rejects.toThrow(
      BadRequestException,
    );
    expect(del).not.toHaveBeenCalled();
  });

  it('refuses to soft delete twice', async () => {
    const { service } = build({
      targetRole: Role.STUDENT,
      deletedAt: new Date(),
    });
    await expect(service.deleteUser('target', 'admin')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('404s for a missing user', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.deleteUser('ghost', 'admin')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('AdminService.health', () => {
  // Probes read these at call time; a developer's shell must not leak into the suite.
  beforeEach(() => {
    delete process.env.SMTP_URL;
    delete process.env.CHATBOT_READY_URL;
  });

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

  it('grades every probe and reports an operational level', async () => {
    const { service } = build();
    const health = await service.health();
    expect(health.level).toBe('operational');
    expect(health.probes.map((p) => [p.key, p.status])).toEqual([
      ['database', 'up'],
      ['redis', 'not-configured'],
      ['storage', 'up'],
      ['chat', 'not-configured'],
      ['mail', 'not-configured'],
    ]);
    expect(health.probes[0].latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('reports an outage when the database is down', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.$queryRaw as jest.Mock).mockRejectedValue(new Error('boom'));
    const health = await service.health();
    expect(health.level).toBe('outage');
    expect(health.probes[0]).toMatchObject({ status: 'down', detail: 'Error' });
  });

  it('reports degraded when an important dependency is down', async () => {
    const { service, storage } = build();
    (storage.exists as jest.Mock).mockRejectedValue(new Error('EACCES'));
    const health = await service.health();
    expect(health.level).toBe('degraded');
    expect(health.status).toBe('ok');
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
