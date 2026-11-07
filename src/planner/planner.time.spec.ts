import { TaskStatus } from '@prisma/client';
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
import { reminderWindow } from './planner.service';

// All fixtures are UTC instants; KL is UTC+8, so 02:00Z is 10:00 KL.
const at = (iso: string) => new Date(iso);

describe('parseDueDate / dueDateKey', () => {
  it('stores a deadline as that day KL midnight', () => {
    expect(parseDueDate('2026-11-13')!.toISOString()).toBe(
      '2026-11-12T16:00:00.000Z',
    );
  });

  it('round-trips the local day', () => {
    expect(dueDateKey(parseDueDate('2026-11-13'))).toBe('2026-11-13');
  });

  it('clears on empty input and rejects a malformed date', () => {
    expect(parseDueDate(null)).toBeNull();
    expect(parseDueDate('')).toBeNull();
    expect(() => parseDueDate('13-11-2026')).toThrow('YYYY-MM-DD');
  });
});

describe('isOverdue', () => {
  const now = at('2026-11-13T02:00:00.000Z'); // 10:00 KL on the 13th

  it('is not overdue on the due day itself', () => {
    expect(isOverdue(parseDueDate('2026-11-13'), TaskStatus.TODO, now)).toBe(
      false,
    );
  });

  it('is overdue the next day', () => {
    expect(isOverdue(parseDueDate('2026-11-12'), TaskStatus.TODO, now)).toBe(
      true,
    );
  });

  it('never marks a completed task overdue', () => {
    expect(
      isOverdue(parseDueDate('2026-01-01'), TaskStatus.COMPLETED, now),
    ).toBe(false);
  });

  it('leaves an undated task alone', () => {
    expect(isOverdue(null, TaskStatus.TODO, now)).toBe(false);
  });
});

describe('daysUntil', () => {
  const now = at('2026-11-13T02:00:00.000Z');

  it('counts whole local days', () => {
    expect(daysUntil(parseDueDate('2026-11-13'), now)).toBe(0);
    expect(daysUntil(parseDueDate('2026-11-14'), now)).toBe(1);
    expect(daysUntil(parseDueDate('2026-11-12'), now)).toBe(-1);
  });
});

describe('todayStart', () => {
  it('is KL midnight, not UTC midnight', () => {
    // 23:30 UTC on the 12th is already the 13th in KL.
    expect(todayStart(new Date('2026-11-12T23:30:00.000Z')).toISOString()).toBe(
      '2026-11-12T16:00:00.000Z',
    );
  });
});

describe('agendaRange / rangeBounds', () => {
  it('defaults to 7 days back and 30 forward', () => {
    const range = agendaRange();
    const span =
      (Date.parse(`${range.to}T00:00:00Z`) -
        Date.parse(`${range.from}T00:00:00Z`)) /
      86_400_000;
    expect(span).toBe(37);
  });

  it('bounds cover the whole last day', () => {
    const bounds = rangeBounds({ from: '2026-11-01', to: '2026-11-30' });
    expect(bounds.gte.toISOString()).toBe('2026-10-31T16:00:00.000Z');
    expect(bounds.lt.toISOString()).toBe('2026-11-30T16:00:00.000Z');
  });

  it('rejects an inverted or oversized range', () => {
    expect(() => agendaRange('2026-11-10', '2026-11-01')).toThrow(
      'must not be after',
    );
    expect(() => agendaRange('2026-01-01', '2026-06-01')).toThrow('62 days');
  });
});

describe('assertTransition', () => {
  it('allows the forward path and reopening', () => {
    expect(() => assertTransition('TODO', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertTransition('IN_PROGRESS', 'COMPLETED')).not.toThrow();
    expect(() => assertTransition('COMPLETED', 'TODO')).not.toThrow();
    expect(() => assertTransition('TODO', 'COMPLETED')).not.toThrow();
  });

  it('treats a no-op as valid', () => {
    expect(() => assertTransition('TODO', 'TODO')).not.toThrow();
  });

  it('rejects reopening straight into progress', () => {
    expect(() => assertTransition('COMPLETED', 'IN_PROGRESS')).toThrow(
      'Cannot move',
    );
  });
});

describe('reminderWindow', () => {
  it('targets a deadline exactly one local day away at 09:00 KL', () => {
    // 09:00 KL on the 12th; the task is due on the 13th.
    const now = new Date('2026-11-12T01:00:00.000Z');
    const { dueAfter, dueBefore } = reminderWindow(now);
    const dueDate = parseDueDate('2026-11-13')!;

    expect(dueDate.getTime()).toBeLessThanOrEqual(dueBefore.getTime());
    expect(dueDate.getTime()).toBeGreaterThan(dueAfter.getTime());
  });

  it('no longer claims a task that is already due today', () => {
    // 10:00 KL on the 13th; the 13th deadline was due for reminder yesterday.
    const now = new Date('2026-11-13T02:00:00.000Z');
    const { dueAfter } = reminderWindow(now);
    expect(parseDueDate('2026-11-13')!.getTime()).toBeLessThan(
      dueAfter.getTime(),
    );
  });
});
