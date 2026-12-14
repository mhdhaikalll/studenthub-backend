import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { readBackupStatus } from './backup-status';

describe('readBackupStatus', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const epoch = (iso: string) =>
    String(Math.floor(new Date(iso).getTime() / 1000));
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'backup-status-'));
    process.env.BACKUP_STATUS_DIR = dir;
    delete process.env.BACKUP_MAX_AGE_HOURS;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env.BACKUP_STATUS_DIR;
  });

  it('is unconfigured without BACKUP_STATUS_DIR', async () => {
    delete process.env.BACKUP_STATUS_DIR;
    await expect(readBackupStatus(now)).resolves.toMatchObject({
      configured: false,
      stale: false,
    });
  });

  it('reads a fresh successful run', async () => {
    writeFileSync(join(dir, 'last-run'), epoch('2026-12-14T06:00:00Z'));
    writeFileSync(join(dir, 'last-result'), 'ok\n');
    writeFileSync(join(dir, 'last-success'), epoch('2026-12-14T06:00:00Z'));
    writeFileSync(join(dir, 'last-size-bytes'), '52428800');
    writeFileSync(join(dir, 'last-duration-seconds'), '14');

    await expect(readBackupStatus(now)).resolves.toMatchObject({
      configured: true,
      lastResult: 'ok',
      failedStep: null,
      lastSuccessAt: '2026-12-14T06:00:00.000Z',
      sizeBytes: 52428800,
      durationSeconds: 14,
      ageHours: 6,
      stale: false,
    });
  });

  it('flags a failed run and an old success', async () => {
    process.env.BACKUP_MAX_AGE_HOURS = '13';
    writeFileSync(join(dir, 'last-result'), 'failed');
    writeFileSync(join(dir, 'last-failed-step'), 'vectors');
    writeFileSync(join(dir, 'last-success'), epoch('2026-12-13T18:00:00Z'));

    await expect(readBackupStatus(now)).resolves.toMatchObject({
      lastResult: 'failed',
      failedStep: 'vectors',
      ageHours: 18,
      maxAgeHours: 13,
      stale: true,
    });
  });

  it('is stale when no backup ever succeeded', async () => {
    await expect(readBackupStatus(now)).resolves.toMatchObject({
      configured: true,
      lastSuccessAt: null,
      stale: true,
    });
  });
});
