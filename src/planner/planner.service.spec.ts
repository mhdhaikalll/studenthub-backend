import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TaskPriority, TaskStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PlannerService, reminderWindow } from './planner.service';

type Mock = jest.Mock;

function build({ owned = true, task = {} } = {}) {
  const base = {
    id: 't1',
    userId: 'u1',
    title: 'Lab report',
    description: null,
    dueDate: new Date('2026-11-12T16:00:00.000Z'),
    priority: TaskPriority.HIGH,
    status: TaskStatus.TODO,
    completedAt: null as Date | null,
    createdAt: new Date('2026-11-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    ...task,
  };

  const findFirst = jest.fn().mockResolvedValue(owned ? base : null);
  const update = jest
    .fn()
    .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ ...base, ...data }),
    );

  const plannerTask = {
    findFirst,
    findMany: jest.fn().mockResolvedValue([base]),
    count: jest.fn().mockResolvedValue(1),
    create: jest.fn().mockResolvedValue(base),
    update,
    delete: jest.fn().mockResolvedValue(base),
  };

  const prisma = {
    plannerTask,
    mentoringSession: { findMany: jest.fn().mockResolvedValue([]) },
  } as unknown as PrismaService;

  return {
    service: new PlannerService(prisma),
    prisma,
    plannerTask,
    update,
    base,
  };
}

describe('PlannerService.list', () => {
  it('scopes every read to the caller', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', {});
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ where: { userId: string } }],
    ];
    expect(arg.where.userId).toBe('u1');
  });

  it('turns overdue into a status + date filter, not a stored flag', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', { overdue: true });
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ where: { status: unknown; dueDate: { lt: Date } } }],
    ];
    expect(arg.where.status).toEqual({ not: TaskStatus.COMPLETED });
    expect(arg.where.dueDate.lt).toBeInstanceOf(Date);
  });

  it('combines overdue with an explicit status instead of dropping it', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', {
      status: [TaskStatus.IN_PROGRESS],
      overdue: true,
    });
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ where: { status: unknown } }],
    ];
    expect(arg.where.status).toEqual({ in: [TaskStatus.IN_PROGRESS] });
  });

  it('drops a contradictory COMPLETED status from an overdue query', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', {
      status: [TaskStatus.COMPLETED],
      overdue: true,
    });
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ where: { status: unknown } }],
    ];
    // No completed task is ever overdue, so the filter can match nothing.
    expect(arg.where.status).toEqual({ in: [] });
  });

  it('filters a date window in KL days', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', { from: '2026-11-01', to: '2026-11-30' });
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ where: { dueDate: { gte: Date; lt: Date } } }],
    ];
    expect(arg.where.dueDate.gte.toISOString()).toBe(
      '2026-10-31T16:00:00.000Z',
    );
    expect(arg.where.dueDate.lt.toISOString()).toBe('2026-11-30T16:00:00.000Z');
  });

  it('paginates', async () => {
    const { service, plannerTask } = build();
    await service.list('u1', { page: 3, limit: 10 });
    const [[arg]] = plannerTask.findMany.mock.calls as [
      [{ skip: number; take: number }],
    ];
    expect(arg.skip).toBe(20);
    expect(arg.take).toBe(10);
  });
});

describe('PlannerService.agenda', () => {
  const session = {
    id: 's1',
    workspaceId: 'w1',
    title: 'Thesis review',
    scheduledAt: new Date('2026-11-13T01:00:00.000Z'),
    durationMinutes: 60,
    mode: 'ONLINE',
    status: 'SCHEDULED',
    mentorId: 'u1',
    menteeId: 'u2',
    workspace: { title: 'Research space' },
  };

  it('merges tasks and the caller own sessions', async () => {
    const { service, prisma } = build();
    (prisma.mentoringSession.findMany as Mock).mockResolvedValue([session]);

    const result = await service.agenda('u1', {});

    expect(result.data).toHaveLength(2);
    const derived = result.data.find(
      (i) => i.sourceType === 'MENTORING_SESSION',
    );
    expect(derived).toMatchObject({
      editable: false,
      priority: null,
      link: '/mentoring/spaces/w1',
      dueDate: '2026-11-13',
    });
  });

  it('only derives live sessions the caller is part of', async () => {
    const { service, prisma } = build();
    await service.agenda('u1', { from: '2026-11-01', to: '2026-11-30' });

    const [[arg]] = (prisma.mentoringSession.findMany as Mock).mock.calls as [
      [{ where: Record<string, unknown> }],
    ];
    expect(arg.where.status).toEqual({ in: ['PROPOSED', 'SCHEDULED'] });
    expect(arg.where.OR).toEqual([{ mentorId: 'u1' }, { menteeId: 'u1' }]);
  });

  it('orders by instant, so a session can sit between two dated tasks', async () => {
    const { service, prisma } = build();
    (prisma.mentoringSession.findMany as Mock).mockResolvedValue([session]);
    const result = await service.agenda('u1', {});
    const titles = result.data.map((i) => i.title);
    expect(titles).toEqual(['Lab report', 'Thesis review']);
  });

  it('sorts a session ahead of a task whose deadline is later', async () => {
    const { service, prisma } = build({
      task: { dueDate: new Date('2026-11-20T16:00:00.000Z') },
    });
    // The session on the 13th must come first even though tasks are built first.
    (prisma.mentoringSession.findMany as Mock).mockResolvedValue([session]);

    const result = await service.agenda('u1', {});
    expect(result.data.map((i) => i.title)).toEqual([
      'Thesis review',
      'Lab report',
    ]);
  });

  it('keeps an undated task last regardless of insertion order', async () => {
    const { service, prisma } = build({ task: { dueDate: null } });
    (prisma.mentoringSession.findMany as Mock).mockResolvedValue([session]);

    const result = await service.agenda('u1', {});
    expect(result.data.map((i) => i.title)).toEqual([
      'Thesis review',
      'Lab report',
    ]);
  });

  it('caps the merged result and reports truncation', async () => {
    const { service, prisma } = build();
    // Two sides each capped at 200; 150 + 150 sorts into 300 entries.
    const tasks = Array.from({ length: 150 }, (_, i) => ({
      id: `t${i}`,
      userId: 'u1',
      title: `Task ${i}`,
      description: null,
      dueDate: new Date('2026-11-10T16:00:00.000Z'),
      priority: TaskPriority.LOW,
      status: TaskStatus.TODO,
      completedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    (prisma.plannerTask.findMany as Mock).mockResolvedValue(tasks);
    (prisma.mentoringSession.findMany as Mock).mockResolvedValue(
      Array.from({ length: 150 }, (_, i) => ({
        ...session,
        id: `s${i}`,
        title: `Session ${i}`,
      })),
    );

    const result = await service.agenda('u1', {});

    expect(result.data).toHaveLength(200);
    expect(result.meta.total).toBe(300);
    expect(result.meta.truncated).toBe(true);
  });

  it('bounds the query itself with take, not just the response slice', async () => {
    const { service, prisma } = build();
    await service.agenda('u1', {});
    const [[tasks]] = (prisma.plannerTask.findMany as Mock).mock.calls as [
      [{ take: number }],
    ];
    const [[sessions]] = (prisma.mentoringSession.findMany as Mock).mock
      .calls as [[{ take: number }]];
    expect(tasks.take).toBe(200);
    expect(sessions.take).toBe(200);
  });

  it('does not flag truncation for a small agenda', async () => {
    const { service } = build();
    const result = await service.agenda('u1', {});
    expect(result.meta.truncated).toBe(false);
  });
});

describe('PlannerService.create', () => {
  it('stores the deadline as KL midnight and defaults priority', async () => {
    const { service, plannerTask } = build();
    await service.create('u1', { title: 'Lab report', dueDate: '2026-11-13' });
    const [[arg]] = plannerTask.create.mock.calls as [
      [{ data: { userId: string; dueDate: Date } }],
    ];
    expect(arg.data.userId).toBe('u1');
    expect(arg.data.dueDate.toISOString()).toBe('2026-11-12T16:00:00.000Z');
  });
});

describe('PlannerService.update', () => {
  it('stamps completedAt when completing', async () => {
    const { service, update } = build();
    await service.update('u1', 't1', { status: TaskStatus.COMPLETED });
    const [[arg]] = update.mock.calls as [
      [{ data: { status: TaskStatus; completedAt: Date } }],
    ];
    expect(arg.data.status).toBe(TaskStatus.COMPLETED);
    expect(arg.data.completedAt).toBeInstanceOf(Date);
  });

  it('clears completedAt when reopening', async () => {
    const { service, update } = build({
      task: { status: TaskStatus.COMPLETED, completedAt: new Date() },
    });
    await service.update('u1', 't1', { status: TaskStatus.TODO });
    const [[arg]] = update.mock.calls as [
      [{ data: { status: TaskStatus; completedAt: null } }],
    ];
    expect(arg.data.completedAt).toBeNull();
  });

  it('rejects skipping the lifecycle', async () => {
    const { service } = build({
      task: { status: TaskStatus.COMPLETED },
    });
    await expect(
      service.update('u1', 't1', { status: TaskStatus.IN_PROGRESS }),
    ).rejects.toThrow(BadRequestException);
  });

  it('resets the reminder only when the deadline actually moves', async () => {
    const { service, update } = build();
    await service.update('u1', 't1', { dueDate: '2026-11-20' });
    let [[arg]] = update.mock.calls as [[{ data: { remindedAt?: null } }]];
    expect(arg.data.remindedAt).toBeNull();

    // Same day: no reset.
    await service.update('u1', 't1', { dueDate: '2026-11-13' });
    [[arg]] = update.mock.calls.slice(-1) as [
      [{ data: { remindedAt?: null } }],
    ];
    expect(arg.data.remindedAt).toBeUndefined();
  });
});

describe('PlannerService ownership', () => {
  it('scopes the lookup by userId, not just the id', async () => {
    const { service, plannerTask } = build();
    await service.detail('u1', 't1');
    const [[arg]] = plannerTask.findFirst.mock.calls as [
      [{ where: { id: string; userId: string } }],
    ];
    expect(arg.where).toEqual({ id: 't1', userId: 'u1' });
  });

  it('404s a task belonging to someone else', async () => {
    const { service } = build({ owned: false });
    await expect(service.detail('u1', 't1')).rejects.toThrow(NotFoundException);
  });

  it('404s on delete before touching the row', async () => {
    const { service, plannerTask } = build({ owned: false });
    await expect(service.remove('u1', 't1')).rejects.toThrow(NotFoundException);
    expect(plannerTask.delete).not.toHaveBeenCalled();
  });
});

describe('reminderWindow', () => {
  it('is exactly the 2h band before the 09:00 KL reminder', () => {
    const now = new Date('2026-11-12T01:00:00.000Z');
    const { dueAfter, dueBefore } = reminderWindow(now);
    expect(dueBefore.getTime() - dueAfter.getTime()).toBe(2 * 60 * 60 * 1000);
    expect(dueAfter.getTime() - now.getTime()).toBe(13 * 60 * 60 * 1000);
  });
});
