import { BadRequestException } from '@nestjs/common';
import { TaskStatus } from '@prisma/client';
import {
  addDays,
  isValidDateKey,
  localDateKey,
  todayKey,
  toUtc,
} from '../mentoring/mentoring.time';

// mentoring.time owns the Asia/Kuala_Lumpur conversion for the whole API, so
// the planner reuses it rather than inventing a second timezone rule.

export const MAX_AGENDA_DAYS = 62;
export const AGENDA_PAST_DAYS = 7;
export const AGENDA_FUTURE_DAYS = 30;

/** A deadline is a date, stored as that day's KL midnight. */
export function parseDueDate(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (!isValidDateKey(value)) {
    throw new BadRequestException('dueDate must be formatted YYYY-MM-DD');
  }
  return toUtc(value, '00:00');
}

export function dueDateKey(dueDate: Date | null): string | null {
  return dueDate ? localDateKey(dueDate) : null;
}

/** Whole days from today (KL) until the deadline; negative once it has passed. */
export function daysUntil(
  dueDate: Date | null,
  now = new Date(),
): number | null {
  if (!dueDate) {
    return null;
  }
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.round(
    (toUtc(localDateKey(dueDate), '00:00').getTime() -
      toUtc(todayKey(now), '00:00').getTime()) /
      dayMs,
  );
}

/** Midnight KL today, the boundary between "due today" and "overdue". */
export function todayStart(now = new Date()): Date {
  return toUtc(todayKey(now), '00:00');
}

/** Due today is not overdue: the deadline is the end of that day. */
export function isOverdue(
  dueDate: Date | null,
  status: TaskStatus,
  now = new Date(),
): boolean {
  return (
    status !== TaskStatus.COMPLETED &&
    dueDate !== null &&
    dueDate < todayStart(now)
  );
}

// Forward through the lifecycle, plus reopening. The only rejected step is
// jumping a completed task straight back to in-progress.
const ALLOWED: Record<TaskStatus, TaskStatus[]> = {
  TODO: ['IN_PROGRESS', 'COMPLETED'],
  IN_PROGRESS: ['COMPLETED', 'TODO'],
  COMPLETED: ['TODO'],
};

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (from === to) {
    return;
  }
  if (!ALLOWED[from].includes(to)) {
    throw new BadRequestException(`Cannot move a ${from} task to ${to}`);
  }
}

export interface AgendaRange {
  from: string;
  to: string;
}

export function agendaRange(from?: string, to?: string): AgendaRange {
  const start = from ?? addDays(todayKey(), -AGENDA_PAST_DAYS);
  const end = to ?? addDays(todayKey(), AGENDA_FUTURE_DAYS);
  if (!isValidDateKey(start) || !isValidDateKey(end)) {
    throw new BadRequestException('from and to must be formatted YYYY-MM-DD');
  }
  if (start > end) {
    throw new BadRequestException('from must not be after to');
  }
  const span =
    (toUtc(end, '00:00').getTime() - toUtc(start, '00:00').getTime()) /
    86_400_000;
  if (span > MAX_AGENDA_DAYS) {
    throw new BadRequestException(
      `Agenda range cannot exceed ${MAX_AGENDA_DAYS} days`,
    );
  }
  return { from: start, to: end };
}

/** Inclusive UTC bounds covering the KL days from..to. */
export function rangeBounds(range: AgendaRange): { gte: Date; lt: Date } {
  return {
    gte: toUtc(range.from, '00:00'),
    lt: toUtc(addDays(range.to, 1), '00:00'),
  };
}
