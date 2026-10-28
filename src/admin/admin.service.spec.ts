import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';

interface UpdateArgs {
  data: Record<string, unknown>;
}

// Reads the data payload of the last user.update call without an `any` cast.
function updatedData(update: jest.Mock): Record<string, unknown> {
  const calls = update.mock.calls as [UpdateArgs][];
  return calls[calls.length - 1][0].data;
}

function build({ admins = 2, targetRole = Role.ADMIN } = {}) {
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
  } as unknown as PrismaService;

  return { service: new AdminService(prisma), update, findMany };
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
  it('reports status and never leaks secrets', () => {
    const { service } = build();
    const health = service.health();
    expect(health.status).toBe('ok');
    expect(JSON.stringify(health)).not.toMatch(
      /DATABASE_URL|JWT_SECRET|password/i,
    );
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
