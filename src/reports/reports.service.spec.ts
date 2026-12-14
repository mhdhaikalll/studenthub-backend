import type { BadgesService } from '../badges/badges.service';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  Prisma,
  ReportReason,
  ReportStatus,
  ReportTargetType,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

type Mock = jest.Mock;

function build({
  duplicate = false,
  ownerId = 'owner',
  targetRole = 'STUDENT',
  duplicateError = false,
} = {}) {
  const discussionUpdate = jest.fn().mockResolvedValue({ count: 1 });
  const resourceUpdate = jest.fn().mockResolvedValue({ count: 1 });
  const discussionDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
  const resourceFindUnique = jest
    .fn()
    .mockResolvedValue({ fileKey: 'resources/r1.pdf' });
  const resourceDelete = jest.fn().mockResolvedValue({});
  const siblingFindMany = jest.fn().mockResolvedValue([]);
  const siblingUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
  const storageDelete = jest.fn().mockResolvedValue(undefined);
  const workspaceUpdate = jest.fn().mockResolvedValue({});
  const profileUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const userUpdate = jest.fn().mockResolvedValue({});
  const reportUpdate = jest
    .fn()
    .mockImplementation((args: { data: { actionTaken?: string } }) =>
      Promise.resolve({ id: 'rep1', actionTaken: args.data.actionTaken }),
    );
  const reportFindFirst = jest
    .fn()
    .mockResolvedValue(duplicate ? { id: 'x' } : null);
  const reportCreate = duplicateError
    ? jest.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      )
    : jest.fn().mockResolvedValue({ id: 'rep1' });

  const tx = {
    discussion: {
      updateMany: discussionUpdate,
      deleteMany: discussionDeleteMany,
    },
    resource: {
      updateMany: resourceUpdate,
      findUnique: resourceFindUnique,
      delete: resourceDelete,
    },
    workspace: { update: workspaceUpdate },
    mentoringProfile: { updateMany: profileUpdateMany },
    user: { update: userUpdate },
    report: {
      update: reportUpdate,
      findMany: siblingFindMany,
      updateMany: siblingUpdateMany,
    },
  };

  const prisma = {
    discussion: {
      findUnique: jest.fn().mockResolvedValue({ authorId: ownerId }),
    },
    resource: {
      findUnique: jest.fn().mockResolvedValue({ uploaderId: ownerId }),
    },
    workspace: {
      findUnique: jest.fn().mockResolvedValue({ ownerId }),
    },
    mentoringWorkspace: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'w1',
        mentorId: 'reporter',
        menteeId: ownerId,
      }),
    },
    mentoringSession: {
      findFirst: jest.fn().mockResolvedValue({ id: 's1' }),
    },
    report: {
      findFirst: reportFindFirst,
      create: reportCreate,
      findUnique: jest.fn().mockResolvedValue({
        id: 'rep1',
        targetType: ReportTargetType.DISCUSSION,
        targetId: 'd1',
        targetUserId: 'owner',
        reporterId: 'reporter',
      }),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue({ role: targetRole }),
    },
    $transaction: jest
      .fn()
      .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  const notifications = {
    create: jest.fn(),
  } as unknown as NotificationsService;
  return {
    service: new ReportsService(
      prisma,
      notifications,
      { evaluateContent: jest.fn() } as unknown as BadgesService,
      { delete: storageDelete } as never,
    ),
    notifications,
    discussionDeleteMany,
    resourceDelete,
    siblingFindMany,
    siblingUpdateMany,
    storageDelete,
    reportCreate,
    reportFindFirst,
    discussionUpdate,
    resourceUpdate,
    userUpdate,
    prisma,
    tx,
  };
}

const dto = {
  targetType: ReportTargetType.DISCUSSION,
  targetId: 'd1',
  reason: ReportReason.SPAM,
  details: 'This is obviously spam content',
};

describe('ReportsService.create', () => {
  it('derives the owner from the target', async () => {
    const { service, reportCreate } = build();
    await service.create('reporter', dto);
    const [[call]] = reportCreate.mock.calls as [
      [{ data: { targetUserId: string } }],
    ];
    expect(call.data.targetUserId).toBe('owner');
  });

  it('scopes the duplicate check to PENDING reports', async () => {
    const { service, reportFindFirst } = build();
    await service.create('reporter', dto);
    const [[arg]] = reportFindFirst.mock.calls as [
      [{ where: { status: ReportStatus } }],
    ];
    expect(arg.where.status).toBe(ReportStatus.PENDING);
  });

  it('rejects reporting your own content', async () => {
    const { service } = build({ ownerId: 'reporter' });
    await expect(service.create('reporter', dto)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects a duplicate pending report', async () => {
    const { service } = build({ duplicate: true });
    await expect(service.create('reporter', dto)).rejects.toThrow(
      ConflictException,
    );
  });

  it('maps a unique violation to 409', async () => {
    const { service } = build({ duplicateError: true });
    await expect(service.create('reporter', dto)).rejects.toThrow(
      ConflictException,
    );
  });

  it('derives the mentoring target from the space, not the client', async () => {
    const { service, reportCreate } = build({ ownerId: 'mentee' });
    await service.create('reporter', {
      ...dto,
      targetType: ReportTargetType.MENTORING,
      targetId: 'w1',
    });
    const [[call]] = reportCreate.mock.calls as [
      [{ data: { targetUserId: string } }],
    ];
    expect(call.data.targetUserId).toBe('mentee');
  });

  it('stores contextId for a session reference', async () => {
    const { service, reportCreate } = build();
    await service.create('reporter', { ...dto, contextId: 's1' });
    const [[call]] = reportCreate.mock.calls as [
      [{ data: { contextId: string | null } }],
    ];
    expect(call.data.contextId).toBe('s1');
  });
});

describe('ReportsService.decide', () => {
  it('ACTIONED hides the discussion and suspends the account in one transaction', async () => {
    const { service, discussionUpdate, userUpdate } = build();
    await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      suspendDays: 7,
    });

    expect(discussionUpdate).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { isHidden: true },
    });
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'owner' } }),
    );
    const [[update]] = userUpdate.mock.calls as [
      [{ data: { suspendedUntil: Date } }],
    ];
    expect(update.data.suspendedUntil).toBeInstanceOf(Date);
  });

  it('DISMISSED touches no content or account', async () => {
    const { service, discussionUpdate, userUpdate } = build();
    await service.decide('rep1', 'admin', { status: 'DISMISSED' });
    expect(discussionUpdate).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('rejects suspendDays without ACTIONED', async () => {
    const { service } = build();
    await expect(
      service.decide('rep1', 'admin', { status: 'DISMISSED', suspendDays: 3 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses to suspend an admin', async () => {
    const { service, userUpdate } = build({ targetRole: 'ADMIN' });
    await expect(
      service.decide('rep1', 'admin', { status: 'ACTIONED', suspendDays: 7 }),
    ).rejects.toThrow(BadRequestException);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('hides a reported resource', async () => {
    const { service, resourceUpdate, prisma } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue({
      id: 'rep1',
      targetType: ReportTargetType.RESOURCE,
      targetId: 'r1',
      targetUserId: 'owner',
      reporterId: 'reporter',
    });
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
    });
    expect(resourceUpdate).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { isHidden: true },
    });
    expect(result.actionTaken).toBe('Resource hidden');
  });

  it('locks a reported workspace', async () => {
    const { service, prisma, tx } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue({
      id: 'rep1',
      targetType: ReportTargetType.WORKSPACE,
      targetId: 'w1',
      targetUserId: 'owner',
      reporterId: 'reporter',
    });
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
    });
    const workspaceUpdate = tx.workspace.update as Mock;
    expect(workspaceUpdate).toHaveBeenCalledWith({
      where: { id: 'w1' },
      data: { isLocked: true },
    });
    expect(result.actionTaken).toBe('Workspace locked');
  });

  it('deactivates a reported mentor profile', async () => {
    const { service, prisma, tx } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue({
      id: 'rep1',
      targetType: ReportTargetType.MENTORING,
      targetId: 'space-1',
      targetUserId: 'mentor-user',
      reporterId: 'reporter',
    });
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
    });
    const profileUpdateMany = tx.mentoringProfile.updateMany as Mock;
    expect(profileUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'mentor-user' },
      data: { isActive: false },
    });
    expect(result.actionTaken).toBe('Mentor profile deactivated');
  });
});

describe('ReportsService.decide with deleteContent', () => {
  const resourceReport = {
    id: 'rep1',
    targetType: ReportTargetType.RESOURCE,
    targetId: 'r1',
    targetUserId: 'owner',
    reporterId: 'reporter',
  };

  it('deletes a reported discussion instead of hiding it', async () => {
    const { service, discussionUpdate, discussionDeleteMany } = build();
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      deleteContent: true,
    });
    expect(discussionDeleteMany).toHaveBeenCalledWith({ where: { id: 'd1' } });
    expect(discussionUpdate).not.toHaveBeenCalled();
    expect(result.actionTaken).toBe('Discussion deleted');
  });

  it('deletes a reported resource and its stored file after commit', async () => {
    const { service, prisma, resourceDelete, storageDelete } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue(resourceReport);
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      deleteContent: true,
    });
    expect(resourceDelete).toHaveBeenCalledWith({ where: { id: 'r1' } });
    expect(storageDelete).toHaveBeenCalledWith('resources/r1.pdf');
    expect(result.actionTaken).toBe('Resource and its file deleted');
  });

  it('still records the decision when the file cannot be removed', async () => {
    const { service, prisma, storageDelete } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue(resourceReport);
    storageDelete.mockRejectedValue(new Error('storage down'));
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      deleteContent: true,
    });
    expect(result.actionTaken).toBe('Resource and its file deleted');
  });

  it('closes other pending reports on the same content and notifies their reporters', async () => {
    const { service, siblingFindMany, siblingUpdateMany, notifications } =
      build();
    siblingFindMany.mockResolvedValue([{ id: 'rep2', reporterId: 'other' }]);
    await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      deleteContent: true,
      adminNote: 'Spam',
    });
    expect(siblingUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['rep2'] } },
        data: expect.objectContaining({
          status: 'ACTIONED',
          actionTaken: 'Discussion deleted',
        }) as unknown,
      }),
    );
    const notify = (notifications as unknown as { create: Mock }).create;
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'other', referenceId: 'rep2' }),
    );
  });

  it('reports content that is already gone instead of failing', async () => {
    const { service, discussionDeleteMany } = build();
    discussionDeleteMany.mockResolvedValue({ count: 0 });
    const result = await service.decide('rep1', 'admin', {
      status: 'ACTIONED',
      deleteContent: true,
    });
    expect(result.actionTaken).toBe('Discussion was already deleted');
  });

  it('rejects deleteContent without ACTIONED', async () => {
    const { service, discussionDeleteMany } = build();
    await expect(
      service.decide('rep1', 'admin', {
        status: 'DISMISSED',
        deleteContent: true,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(discussionDeleteMany).not.toHaveBeenCalled();
  });

  it('rejects deleteContent on a workspace report', async () => {
    const { service, prisma } = build();
    (prisma.report.findUnique as Mock).mockResolvedValue({
      ...resourceReport,
      targetType: ReportTargetType.WORKSPACE,
    });
    await expect(
      service.decide('rep1', 'admin', {
        status: 'ACTIONED',
        deleteContent: true,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hiding (the default) closes no other reports', async () => {
    const { service, siblingUpdateMany } = build();
    await service.decide('rep1', 'admin', { status: 'ACTIONED' });
    expect(siblingUpdateMany).not.toHaveBeenCalled();
  });
});

describe('ReportsService.list', () => {
  it('paginates', async () => {
    const { service, prisma } = build();
    await service.list({ page: 2, limit: 10 });
    const [[arg]] = (prisma.report.findMany as Mock).mock.calls as [
      [{ skip: number; take: number }],
    ];
    expect(arg.skip).toBe(10);
    expect(arg.take).toBe(10);
  });

  it('paginates the caller own reports too', async () => {
    const { service, prisma } = build();
    await service.mine('reporter', { page: 2, limit: 5 });
    const [[arg]] = (prisma.report.findMany as Mock).mock.calls as [
      [{ skip: number; take: number }],
    ];
    expect(arg.skip).toBe(5);
    expect(arg.take).toBe(5);
  });
});
