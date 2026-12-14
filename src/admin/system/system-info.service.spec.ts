import { readdirSync } from 'fs';
import { resolve } from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { SystemInfoService } from './system-info.service';

function service(rows: unknown[] | Error) {
  const prisma = {
    $queryRaw: jest.fn(() =>
      rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows),
    ),
  } as unknown as PrismaService;
  return new SystemInfoService(prisma);
}

// The suite runs from the package root, so the shipped folder is the real one.
const shipped = readdirSync(resolve(process.cwd(), 'prisma/migrations'), {
  withFileTypes: true,
})
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

describe('SystemInfoService', () => {
  beforeEach(() => delete process.env.BACKUP_STATUS_DIR);

  it('reports the latest applied migration, failed ones and pending ones', async () => {
    const at = (d: string) => new Date(d);
    const applied = shipped.slice(0, -1).map((name, i) => ({
      migration_name: name,
      started_at: at(`2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`),
      finished_at: at('2026-01-02T00:00:00Z'),
      rolled_back_at: null,
    }));
    const broken = {
      migration_name: 'broken',
      started_at: at('2026-12-01T00:00:00Z'),
      finished_at: null,
      rolled_back_at: null,
    };
    const info = await service([...applied, broken]).info();

    expect(info.migrations).toMatchObject({
      available: true,
      latest: shipped.at(-2),
      applied: shipped.length - 1,
      failed: ['broken'],
      pending: [shipped.at(-1)],
    });
    expect(info.build.nodeVersion).toBe(process.version);
    expect(info.backup.configured).toBe(false);
  });

  it('survives an unreadable migration table', async () => {
    const info = await service(new Error('relation does not exist')).info();
    expect(info.migrations).toMatchObject({ available: false, pending: null });
  });
});
