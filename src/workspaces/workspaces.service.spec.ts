import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { WorkspaceRole } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from './workspaces.service';

interface Options {
  memberRole?: WorkspaceRole | null;
  isLocked?: boolean;
  messageCount?: number;
  pageRows?: unknown[];
}

function build(options: Options = {}) {
  const created: unknown[] = [];
  const tx = {
    workspaceMessage: {
      create: jest.fn().mockImplementation(({ data }: { data: unknown }) => {
        created.push(data);
        return Promise.resolve({ id: 'm1' });
      }),
    },
    workspaceMember: {
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
    workspaceActivity: { create: jest.fn().mockResolvedValue({}) },
    workspace: { update: jest.fn().mockResolvedValue({}) },
  };

  const prisma = {
    workspace: {
      findUnique: jest.fn().mockResolvedValue({
        isLocked: options.isLocked ?? false,
        visibility: 'PUBLIC',
      }),
    },
    workspaceMember: {
      findUnique: jest
        .fn()
        .mockImplementation(() =>
          options.memberRole === null || options.memberRole === undefined
            ? Promise.resolve(null)
            : Promise.resolve({ role: options.memberRole, id: 'mem1' }),
        ),
      count: jest.fn().mockResolvedValue(options.messageCount ?? 1),
    },
    workspaceMessage: {
      findMany: jest.fn().mockResolvedValue(options.pageRows ?? []),
      create: jest.fn().mockImplementation(({ data }: { data: unknown }) => {
        created.push(data);
        return Promise.resolve({ id: 'm1', ...(data as object) });
      }),
    },
    notification: { create: jest.fn() },
    $transaction: jest
      .fn()
      .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  const broadcaster = { message: jest.fn(), memberRemoved: jest.fn() };
  const service = new WorkspacesService(
    prisma,
    new PersonalizationService(prisma),
    { create: jest.fn() } as unknown as NotificationsService,
  );
  service.setBroadcaster(broadcaster);

  return { service, prisma, broadcaster, created, tx };
}

describe('WorkspacesService.createMessage', () => {
  it('persists, trims and broadcasts once', async () => {
    const { service, broadcaster, created } = build({
      memberRole: WorkspaceRole.MEMBER,
    });
    await service.createMessage('w1', 'u1', { content: '  hello  ' });

    expect((created[0] as { content: string }).content).toBe('hello');
    expect(broadcaster.message).toHaveBeenCalledTimes(1);
    expect(broadcaster.message).toHaveBeenCalledWith(
      'w1',
      expect.objectContaining({ id: 'm1' }),
    );
  });

  it('accepts exactly 4000 characters and rejects 4001', async () => {
    const { service } = build({ memberRole: WorkspaceRole.MEMBER });
    await expect(
      service.createMessage('w1', 'u1', { content: 'a'.repeat(4000) }),
    ).resolves.toBeDefined();
    await expect(
      service.createMessage('w1', 'u1', { content: 'a'.repeat(4001) }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects whitespace-only content', async () => {
    const { service } = build({ memberRole: WorkspaceRole.MEMBER });
    await expect(
      service.createMessage('w1', 'u1', { content: '   ' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hides the workspace from non-members with 404', async () => {
    const { service, broadcaster } = build({ memberRole: null });
    await expect(
      service.createMessage('w1', 'u1', { content: 'hi' }),
    ).rejects.toThrow(NotFoundException);
    expect(broadcaster.message).not.toHaveBeenCalled();
  });

  it('refuses to write into a locked workspace', async () => {
    const { service } = build({
      memberRole: WorkspaceRole.OWNER,
      isLocked: true,
    });
    await expect(
      service.createMessage('w1', 'u1', { content: 'hi' }),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('WorkspacesService.messages', () => {
  const row = (id: string) => ({
    id,
    content: id,
    createdAt: new Date('2026-03-10T08:00:00.000Z'),
  });

  it('returns hasMore and a nextCursor when an extra row exists', async () => {
    const { service } = build({
      memberRole: WorkspaceRole.MEMBER,
      pageRows: [row('a'), row('b'), row('c')],
    });

    const page = await service.messages('w1', 'u1', { limit: 2 });
    expect(page.data).toHaveLength(2);
    expect(page.meta.hasMore).toBe(true);
    expect(page.meta.nextCursor).toBeTruthy();
  });

  it('omits the cursor on the final page', async () => {
    const { service } = build({
      memberRole: WorkspaceRole.MEMBER,
      pageRows: [row('a')],
    });
    const page = await service.messages('w1', 'u1', { limit: 30 });
    expect(page.meta.hasMore).toBe(false);
    expect(page.meta.nextCursor).toBeNull();
  });

  it('rejects an unparseable cursor instead of restarting the page', async () => {
    const { service } = build({ memberRole: WorkspaceRole.MEMBER });
    await expect(
      service.messages('w1', 'u1', { cursor: 'garbage' }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('WorkspacesService.removeMember', () => {
  it('refuses to remove the owner', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.workspaceMember.findUnique as jest.Mock)
      .mockResolvedValueOnce({ role: WorkspaceRole.ADMIN })
      .mockResolvedValueOnce({ role: WorkspaceRole.OWNER });

    await expect(service.removeMember('w1', 'admin', 'owner')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('an admin cannot remove a peer admin', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.workspaceMember.findUnique as jest.Mock)
      .mockResolvedValueOnce({ role: WorkspaceRole.ADMIN })
      .mockResolvedValueOnce({ role: WorkspaceRole.ADMIN });

    await expect(
      service.removeMember('w1', 'admin1', 'admin2'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows self-leave and evicts the socket', async () => {
    const { service, broadcaster } = build();
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.workspaceMember.findUnique as jest.Mock)
      .mockResolvedValueOnce({ role: WorkspaceRole.MEMBER })
      .mockResolvedValueOnce({ role: WorkspaceRole.MEMBER });

    await service.removeMember('w1', 'u1', 'u1');
    expect(broadcaster.memberRemoved).toHaveBeenCalledWith('w1', 'u1');
  });
});
