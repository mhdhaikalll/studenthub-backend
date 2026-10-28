// Asia/Kuala_Lumpur has a fixed UTC+8 offset and no DST, so plain arithmetic is exact.
// Every wall-clock conversion lives here; nothing else may call Date#getDay/getHours.
const OFFSET_MINUTES = 8 * 60;

const pad = (value: number) => String(value).padStart(2, '0');

const shifted = (instant: Date) =>
  new Date(instant.getTime() + OFFSET_MINUTES * 60_000);

export function toUtc(dateKey: string, time: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute) - OFFSET_MINUTES * 60_000,
  );
}

export function weekdayOf(instant: Date): number {
  return shifted(instant).getUTCDay();
}

export function localDateKey(instant: Date): string {
  const local = shifted(instant);
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
}

export function localTimeOf(instant: Date): string {
  const local = shifted(instant);
  return `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

export function todayKey(now = new Date()): string {
  return localDateKey(now);
}

export function isValidDateKey(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(toUtc(value, '00:00').getTime())
  );
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function minutesOf(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function dateKeysBetween(from: string, to: string): string[] {
  const keys: string[] = [];
  for (let key = from; key <= to; key = addDays(key, 1)) {
    keys.push(key);
    if (keys.length > 400) {
      break;
    }
  }
  return keys;
}

export function endOf(start: Date, durationMinutes: number): Date {
  return new Date(start.getTime() + durationMinutes * 60_000);
}

export function overlaps(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart < bEnd && aEnd > bStart;
}
