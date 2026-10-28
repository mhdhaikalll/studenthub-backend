import {
  addDays,
  dateKeysBetween,
  endOf,
  isValidDateKey,
  localDateKey,
  localTimeOf,
  minutesOf,
  overlaps,
  toUtc,
  weekdayOf,
} from './mentoring.time';

describe('toUtc / localDateKey / localTimeOf', () => {
  it('treats wall-clock times as UTC+8 and round-trips them', () => {
    const instant = toUtc('2026-03-10', '09:00');
    expect(instant.toISOString()).toBe('2026-03-10T01:00:00.000Z');
    expect(localDateKey(instant)).toBe('2026-03-10');
    expect(localTimeOf(instant)).toBe('09:00');
  });

  it('keeps the local date across the UTC midnight boundary', () => {
    // 23:30 UTC is already the next day in Kuala Lumpur.
    const instant = new Date('2026-03-10T23:30:00.000Z');
    expect(localDateKey(instant)).toBe('2026-03-11');
    expect(localTimeOf(instant)).toBe('07:30');
  });
});

describe('weekdayOf', () => {
  it('reads the weekday in the local zone, not the host zone', () => {
    // 2026-03-14 is a Saturday.
    expect(weekdayOf(toUtc('2026-03-14', '12:00'))).toBe(6);
    expect(weekdayOf(toUtc('2026-03-15', '12:00'))).toBe(0);
  });
});

describe('addDays / dateKeysBetween', () => {
  it('adds days across month boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('enumerates an inclusive range', () => {
    expect(dateKeysBetween('2026-03-01', '2026-03-03')).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
    ]);
  });
});

describe('validation helpers', () => {
  it('accepts and rejects date keys', () => {
    expect(isValidDateKey('2026-03-10')).toBe(true);
    expect(isValidDateKey('2026-3-10')).toBe(false);
    expect(isValidDateKey('not-a-date')).toBe(false);
  });

  it('parses HH:mm into minutes', () => {
    expect(minutesOf('09:30')).toBe(570);
    expect(minutesOf('00:00')).toBe(0);
  });
});

describe('overlaps', () => {
  const at = (hour: number, minute = 0) =>
    toUtc(
      '2026-03-10',
      `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    );

  it('detects partial and containing overlaps', () => {
    expect(overlaps(at(9), at(10), at(9, 30), at(10, 30))).toBe(true);
    expect(overlaps(at(9), at(12), at(10), at(11))).toBe(true);
  });

  it('treats touching edges as free', () => {
    expect(overlaps(at(9), at(10), at(10), at(11))).toBe(false);
    expect(overlaps(at(9), at(10), at(8), at(9))).toBe(false);
  });
});

describe('endOf', () => {
  it('adds the duration in minutes', () => {
    expect(endOf(toUtc('2026-03-10', '09:00'), 90).toISOString()).toBe(
      '2026-03-10T02:30:00.000Z',
    );
  });
});
