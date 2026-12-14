import { Injectable, Logger } from '@nestjs/common';
import { readdir } from 'fs/promises';
import { resolve } from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { buildInfo, BuildInfo } from '../../observability/build-info';
import { BackupStatus, readBackupStatus } from './backup-status';

interface MigrationRow {
  migration_name: string;
  started_at: Date;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

export interface MigrationStatus {
  available: boolean;
  latest: string | null;
  latestAppliedAt: string | null;
  applied: number;
  /** Started but never finished and not rolled back: `migrate deploy` will refuse to run. */
  failed: string[];
  /** Shipped in this image but not recorded in the database. Null when the folder is not shipped. */
  pending: string[] | null;
}

export interface SystemInfo {
  build: BuildInfo;
  migrations: MigrationStatus;
  backup: BackupStatus;
}

@Injectable()
export class SystemInfoService {
  private readonly logger = new Logger(SystemInfoService.name);

  constructor(private readonly prisma: PrismaService) {}

  async info(): Promise<SystemInfo> {
    const [migrations, backup] = await Promise.all([
      this.migrations(),
      readBackupStatus(),
    ]);
    return { build: buildInfo(), migrations, backup };
  }

  private async migrations(): Promise<MigrationStatus> {
    let rows: MigrationRow[];
    try {
      rows = await this.prisma.$queryRaw<MigrationRow[]>`
        SELECT migration_name, started_at, finished_at, rolled_back_at
        FROM _prisma_migrations
        ORDER BY started_at ASC`;
    } catch (error) {
      this.logger.warn(`migration table unreadable: ${(error as Error).name}`);
      return {
        available: false,
        latest: null,
        latestAppliedAt: null,
        applied: 0,
        failed: [],
        pending: null,
      };
    }

    const applied = rows.filter((r) => r.finished_at && !r.rolled_back_at);
    const failed = rows
      .filter((r) => !r.finished_at && !r.rolled_back_at)
      .map((r) => r.migration_name);
    const latest = applied.at(-1) ?? null;
    const known = new Set(applied.map((r) => r.migration_name));
    const shipped = await this.shippedMigrations();

    return {
      available: true,
      latest: latest?.migration_name ?? null,
      latestAppliedAt: latest?.finished_at?.toISOString() ?? null,
      applied: applied.length,
      failed,
      pending: shipped ? shipped.filter((name) => !known.has(name)) : null,
    };
  }

  private async shippedMigrations(): Promise<string[] | null> {
    try {
      const entries = await readdir(
        resolve(process.cwd(), 'prisma/migrations'),
        {
          withFileTypes: true,
        },
      );
      return entries
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort();
    } catch {
      return null;
    }
  }
}
