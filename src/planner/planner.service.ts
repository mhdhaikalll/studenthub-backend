import { Injectable, NotFoundException } from '@nestjs/common';
import { MentoringSessionStatus, Prisma, TaskStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AgendaQueryDto,
  CreateTaskDto,
  ListTasksDto,
  TaskSort,
  UpdateTaskDto,
} from './dto/planner.dto';
import {
  agendaRange,
  assertTransition,
  daysUntil,
  dueDateKey,
  isOverdue,
  parseDueDate,
  rangeBounds,
  todayStart,
} from './planner.time';

const TASK_SELECT = {
  id: true,
  userId: true,
  title: true,
  description: true,
  dueDate: true,
  priority: true,
  status: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PlannerTaskSelect;

type TaskRow = Prisma.PlannerTaskGetPayload<{ select: typeof TASK_SELECT }>;

const SESSION_SELECT = {
  id: true,
  workspaceId: true,
  title: true,
  scheduledAt: true,
  status: true,
  workspace: { select: { title: true } },
} satisfies Prisma.MentoringSessionSelect;

type SessionRow = Prisma.MentoringSessionGetPayload<{
  select: typeof SESSION_SELECT;
}>;

// Sessions in these states are still on someone's calendar.
const LIVE_SESSION_STATUSES = [
  MentoringSessionStatus.PROPOSED,
  MentoringSessionStatus.SCHEDULED,
];

// Hard cap on the merged agenda, so a wide date range cannot return an
// unbounded payload. Matches the 200-row ceiling the reminder sweep uses.
const AGENDA_ITEM_LIMIT = 200;

const SESSION_STATUS_LABEL: Partial<Record<MentoringSessionStatus, string>> = {
  PROPOSED: 'Awaiting confirmation',
  SCHEDULED: 'Scheduled',
};

export interface AgendaItem {
  id: string;
  sourceType: 'TASK' | 'MENTORING_SESSION';
  sourceId: string | null;
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: string | null;
  status: string;
  completedAt: string | null;
  daysUntilDue: number | null;
  isOverdue: boolean;
  editable: boolean;
  link: string | null;
}

@Injectable()
export class PlannerService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, query: ListTasksDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.PlannerTaskWhereInput = { userId };

    if (query.status?.length) {
      where.status = { in: query.status };
    }
    if (query.priority) {
      where.priority = query.priority;
    }
    if (query.overdue) {
      // Compose with an explicit status filter instead of overwriting it, so
      // `status=IN_PROGRESS&overdue=true` means both, not "all overdue". Asking
      // for overdue completed tasks is contradictory and yields nothing.
      where.status = query.status?.length
        ? { in: query.status.filter((s) => s !== TaskStatus.COMPLETED) }
        : { not: TaskStatus.COMPLETED };
      where.dueDate = { lt: todayStart() };
    } else if (query.from || query.to) {
      where.dueDate = rangeBounds(agendaRange(query.from, query.to));
    }

    const [total, rows] = await Promise.all([
      this.prisma.plannerTask.count({ where }),
      this.prisma.plannerTask.findMany({
        where,
        select: TASK_SELECT,
        orderBy: this.orderBy(query.sort),
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.toTaskItem(row)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * The agenda merges the caller's tasks with their mentoring sessions at read
   * time. Nothing is copied into PlannerTask, so a rescheduled session can
   * never leave a stale duplicate behind.
   */
  async agenda(userId: string, query: AgendaQueryDto) {
    const range = agendaRange(query.from, query.to);
    const dueDate = rangeBounds(range);

    // A window is a soft bound, not a row bound. Cap both sides so a busy
    // 62-day range cannot return an unbounded payload.
    const [tasks, sessions] = await Promise.all([
      this.prisma.plannerTask.findMany({
        where: { userId, dueDate },
        select: TASK_SELECT,
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        take: AGENDA_ITEM_LIMIT,
      }),
      this.prisma.mentoringSession.findMany({
        where: {
          status: { in: LIVE_SESSION_STATUSES },
          scheduledAt: dueDate,
          OR: [{ mentorId: userId }, { menteeId: userId }],
        },
        select: SESSION_SELECT,
        orderBy: { scheduledAt: 'asc' },
        take: AGENDA_ITEM_LIMIT,
      }),
    ]);

    const entries = [
      ...tasks.map((task) => ({
        item: this.toTaskItem(task),
        at: task.dueDate?.getTime() ?? Number.MAX_SAFE_INTEGER,
      })),
      ...sessions.map((session) => ({
        item: this.toSessionItem(session),
        at: session.scheduledAt.getTime(),
      })),
    ].sort((a, b) => a.at - b.at || a.item.title.localeCompare(b.item.title));

    const data = entries.slice(0, AGENDA_ITEM_LIMIT).map((entry) => entry.item);

    return {
      data,
      meta: {
        from: range.from,
        to: range.to,
        total: entries.length,
        // True when the range held more items than the page can carry.
        truncated: entries.length > data.length,
      },
    };
  }

  async detail(userId: string, id: string) {
    const task = await this.findOwned(userId, id);
    return this.toTaskItem(task);
  }

  async create(userId: string, dto: CreateTaskDto) {
    const task = await this.prisma.plannerTask.create({
      data: {
        userId,
        title: dto.title,
        description: dto.description || null,
        dueDate: parseDueDate(dto.dueDate),
        priority: dto.priority,
      },
      select: TASK_SELECT,
    });
    return this.toTaskItem(task);
  }

  async update(userId: string, id: string, dto: UpdateTaskDto) {
    const existing = await this.findOwned(userId, id);

    const data: Prisma.PlannerTaskUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) {
      data.description = dto.description || null;
    }
    if (dto.priority !== undefined) data.priority = dto.priority;

    if (dto.dueDate !== undefined) {
      data.dueDate = parseDueDate(dto.dueDate);
      // A moved deadline is a new deadline, so it earns a fresh reminder.
      if (dueDateKey(existing.dueDate) !== dto.dueDate) {
        data.remindedAt = null;
      }
    }

    if (dto.status !== undefined) {
      assertTransition(existing.status, dto.status);
      if (dto.status !== existing.status) {
        data.status = dto.status;
        data.completedAt =
          dto.status === TaskStatus.COMPLETED ? new Date() : null;
      }
    }

    const task = await this.prisma.plannerTask.update({
      where: { id },
      data,
      select: TASK_SELECT,
    });
    return this.toTaskItem(task);
  }

  async remove(userId: string, id: string) {
    await this.findOwned(userId, id);
    await this.prisma.plannerTask.delete({ where: { id } });
  }

  private orderBy(
    sort: TaskSort = 'dueDate',
  ): Prisma.PlannerTaskOrderByWithRelationInput[] {
    if (sort === 'priority') {
      return [{ priority: 'desc' }, { dueDate: 'asc' }];
    }
    if (sort === 'createdAt') {
      return [{ createdAt: 'desc' }];
    }
    // Undated tasks sort last, otherwise they crowd out real deadlines.
    return [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }];
  }

  // Scoped to the caller; another user's task is a 404, never a 403.
  private async findOwned(userId: string, id: string): Promise<TaskRow> {
    const task = await this.prisma.plannerTask.findFirst({
      where: { id, userId },
      select: TASK_SELECT,
    });
    if (!task) {
      throw new NotFoundException('Task not found');
    }
    return task;
  }

  private toTaskItem(task: TaskRow): AgendaItem {
    return {
      id: task.id,
      sourceType: 'TASK',
      sourceId: null,
      title: task.title,
      description: task.description,
      dueDate: dueDateKey(task.dueDate),
      priority: task.priority,
      status: task.status,
      completedAt: task.completedAt?.toISOString() ?? null,
      daysUntilDue: daysUntil(task.dueDate),
      isOverdue: isOverdue(task.dueDate, task.status),
      editable: true,
      link: null,
    };
  }

  private toSessionItem(session: SessionRow): AgendaItem {
    return {
      id: session.id,
      sourceType: 'MENTORING_SESSION',
      sourceId: session.workspaceId,
      title: session.title,
      description: session.workspace.title,
      // Sessions carry a time, so the day key comes from the instant itself.
      dueDate: dueDateKey(session.scheduledAt),
      priority: null,
      status: SESSION_STATUS_LABEL[session.status] ?? session.status,
      completedAt: null,
      daysUntilDue: daysUntil(session.scheduledAt),
      isOverdue: false,
      // Read-only here: the mentoring module owns the row.
      editable: false,
      link: `/mentoring/spaces/${session.workspaceId}`,
    };
  }
}

/**
 * Reminder sweep window. The reminder is due at 09:00 KL the day before the
 * deadline. Because `dueDate` is stored as KL midnight, that instant is
 * `dueDate - 15h`; the sweep accepts deadlines in `(now + 13h, now + 15h]`, a
 * two-hour catch-up band so a skipped hourly run still fires while a task that
 * is already due is never announced as "tomorrow".
 */
export const REMINDER_CATCHUP_MS = 2 * 60 * 60 * 1000;

export function reminderWindow(now: Date) {
  return {
    dueAfter: new Date(
      now.getTime() + 15 * 60 * 60 * 1000 - REMINDER_CATCHUP_MS,
    ),
    dueBefore: new Date(now.getTime() + 15 * 60 * 60 * 1000),
  };
}
