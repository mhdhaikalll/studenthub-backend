import { TaskStatus } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PlannerReminderService } from './planner-reminder.service';

type Mock = jest.Mock;

function build({ claimed = 1, tasks = [] as unknown[] } = {}) {
  const updateMany = jest.fn().mockResolvedValue({ count: claimed });
  const create = jest.fn().mockResolvedValue(null);
  const findMany = jest.fn().mockResolvedValue(tasks);

  const prisma = {
    plannerTask: { findMany, updateMany },
  } as unknown as PrismaService;

  const notifications = { create } as unknown as NotificationsService;
  return {
    service: new PlannerReminderService(prisma, notifications),
    prisma,
    findMany,
    updateMany,
    create,
  };
}

const task = {
  id: 't1',
  userId: 'u1',
  title: 'Lab report',
  dueDate: new Date('2026-11-12T16:00:00.000Z'),
};

describe('PlannerReminderService.sweep', () => {
  it('only considers unfinished, unreminded tasks', async () => {
    const { service, prisma } = build();
    await service.sweep(new Date('2026-11-12T01:00:00.000Z'));

    const [[arg]] = (prisma.plannerTask.findMany as Mock).mock.calls as [
      [{ where: Record<string, unknown>; take: number }],
    ];
    expect(arg.where.status).toEqual({
      in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS],
    });
    expect(arg.where.remindedAt).toBeNull();
    expect(arg.take).toBe(200);
  });

  it('claims before notifying so a retried sweep cannot double-send', async () => {
    const { service, updateMany, create } = build({ tasks: [task] });
    const result = await service.sweep(new Date('2026-11-12T01:00:00.000Z'));

    const [[claim]] = updateMany.mock.calls as [
      [{ where: { id: string; remindedAt: null }; data: { remindedAt: Date } }],
    ];
    expect(claim.where).toEqual({ id: 't1', remindedAt: null });
    expect(claim.data.remindedAt).toBeInstanceOf(Date);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        type: 'PLANNER_REMINDER',
        referenceId: 't1',
      }),
    );
    expect(result).toEqual({ sent: 1 });
  });

  it('skips a task another run already claimed', async () => {
    const { service, create } = build({ claimed: 0, tasks: [task] });
    const result = await service.sweep(new Date('2026-11-12T01:00:00.000Z'));

    expect(create).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0 });
  });

  it('names the local due day, not the UTC instant', async () => {
    const { service, create } = build({ tasks: [task] });
    await service.sweep(new Date('2026-11-12T01:00:00.000Z'));
    const [[arg]] = create.mock.calls as [[{ message: string }]];
    expect(arg.message).toContain('2026-11-13');
  });

  it('skips a row whose deadline is null despite the range filter', async () => {
    const { service, updateMany, create } = build({
      tasks: [{ ...task, dueDate: null }],
    });
    const result = await service.sweep(new Date('2026-11-12T01:00:00.000Z'));

    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: 0 });
  });
});

describe('PlannerReminderService scheduling', () => {
  const original = process.env.REDIS_URL;

  afterEach(() => {
    jest.useRealTimers();
    if (original === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = original;
    }
  });

  // Regression: the planner has no BullMQ worker, so gating the timer on
  // REDIS_URL meant production (which sets it) never sent a reminder.
  it('installs the sweep timer even when Redis is configured', () => {
    process.env.REDIS_URL = 'redis://redis:6379';
    jest.useFakeTimers();
    const { service, findMany } = build();

    service.onModuleInit();

    const spy = findMany;
    const before = spy.mock.calls.length;
    jest.advanceTimersByTime(60 * 60 * 1000);
    expect(spy.mock.calls.length).toBeGreaterThan(before);
  });

  it('installs the sweep timer without Redis', () => {
    delete process.env.REDIS_URL;
    jest.useFakeTimers();
    const { service, findMany } = build();

    service.onModuleInit();

    const spy = findMany;
    const before = spy.mock.calls.length;
    jest.advanceTimersByTime(60 * 60 * 1000);
    expect(spy.mock.calls.length).toBeGreaterThan(before);
  });
});
