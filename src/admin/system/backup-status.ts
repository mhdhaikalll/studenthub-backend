import { readFile } from 'fs/promises';
import { join } from 'path';

export interface BackupStatus {
  configured: boolean;
  lastRunAt: string | null;
  lastResult: 'ok' | 'failed' | null;
  /** The step that failed (postgres, vectors, uploads, verify), when the last run failed. */
  failedStep: string | null;
  lastSuccessAt: string | null;
  sizeBytes: number | null;
  durationSeconds: number | null;
  ageHours: number | null;
  maxAgeHours: number;
  stale: boolean;
}

const DEFAULT_MAX_AGE_HOURS = 24;

async function readText(dir: string, name: string): Promise<string | null> {
  try {
    const text = (await readFile(join(dir, name), 'utf8')).trim();
    return text || null;
  } catch {
    return null;
  }
}

function epoch(text: string | null): Date | null {
  const n = Number(text);
  return text && Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;
}

function int(text: string | null): number | null {
  const n = Number(text);
  return text && Number.isFinite(n) ? n : null;
}

/**
 * Reads the plain files the backup container writes into BACKUP_STATUS_DIR
 * (a shared volume mounted read-only here). Only status files are shared, never
 * the dumps themselves.
 */
export async function readBackupStatus(
  now = new Date(),
): Promise<BackupStatus> {
  const rawMax = Number(process.env.BACKUP_MAX_AGE_HOURS);
  const maxAgeHours =
    Number.isFinite(rawMax) && rawMax > 0 ? rawMax : DEFAULT_MAX_AGE_HOURS;
  const dir = process.env.BACKUP_STATUS_DIR?.trim();
  if (!dir) {
    return {
      configured: false,
      lastRunAt: null,
      lastResult: null,
      failedStep: null,
      lastSuccessAt: null,
      sizeBytes: null,
      durationSeconds: null,
      ageHours: null,
      maxAgeHours,
      stale: false,
    };
  }

  const [run, result, step, success, size, duration] = await Promise.all([
    readText(dir, 'last-run'),
    readText(dir, 'last-result'),
    readText(dir, 'last-failed-step'),
    readText(dir, 'last-success'),
    readText(dir, 'last-size-bytes'),
    readText(dir, 'last-duration-seconds'),
  ]);
  const successAt = epoch(success);
  const ageHours = successAt
    ? Math.round(((now.getTime() - successAt.getTime()) / 3_600_000) * 10) / 10
    : null;
  const lastResult = result === 'ok' || result === 'failed' ? result : null;

  return {
    configured: true,
    lastRunAt: epoch(run)?.toISOString() ?? null,
    lastResult,
    failedStep: lastResult === 'failed' ? step : null,
    lastSuccessAt: successAt?.toISOString() ?? null,
    sizeBytes: int(size),
    durationSeconds: int(duration),
    ageHours,
    maxAgeHours,
    // Never having succeeded is as bad as being too old.
    stale: ageHours === null || ageHours > maxAgeHours,
  };
}
