import { Injectable, Logger } from '@nestjs/common';
import { BadgeCategory, NotificationType, Prisma } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  BadgeCountersService,
  contentBadgeCodes,
} from './badge-counters.service';
import {
  BADGE_CATALOGUE,
  definitionOf,
  isRevocable,
  type BadgeMetric,
} from './badges.catalogue';

const BADGE_SELECT = {
  id: true,
  code: true,
  category: true,
  audience: true,
  label: true,
  description: true,
  awardedAt: true,
} as const;

export interface BadgeProgress {
  code: string;
  current: number;
  target: number;
  earned: boolean;
}

/**
 * Awards, revokes and reads badges for every module. Change record:
 * docs/changes/2026-12-09-general-badges.md
 */
@Injectable()
export class BadgesService {
  private readonly logger = new Logger(BadgesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly counters: BadgeCountersService,
  ) {}

  catalogue() {
    return BADGE_CATALOGUE.map(
      ({ code, category, audience, label, description, target }) => ({
        code,
        category,
        audience,
        label,
        description,
        target,
      }),
    );
  }

  /** Badges currently held; revoked rows are history, not shown. */
  mine(userId: string, category?: BadgeCategory) {
    return this.prisma.badge.findMany({
      where: { userId, revokedAt: null, ...(category ? { category } : {}) },
      orderBy: { awardedAt: 'desc' },
      select: BADGE_SELECT,
    });
  }

  async progress(userId: string): Promise<BadgeProgress[]> {
    const [mentoring, content, held] = await Promise.all([
      this.counters.mentoring(userId),
      this.counters.content(userId),
      this.prisma.badge.findMany({
        where: { userId, revokedAt: null },
        select: { code: true },
      }),
    ]);
    const values: Record<BadgeMetric, number> = { ...mentoring, ...content };
    const earned = new Set(held.map((row) => row.code));

    return BADGE_CATALOGUE.filter(
      (entry) => entry.metric !== null && entry.target !== null,
    ).map((entry) => ({
      code: entry.code,
      current: values[entry.metric!],
      target: entry.target!,
      earned: earned.has(entry.code),
    }));
  }

  /**
   * Re-checks the content badges for one student. Called after anything that
   * can change them: a vote, a download, content hidden or deleted. Never
   * throws: a badge is not worth failing the action that triggered it.
   */
  async evaluateContent(userId: string): Promise<void> {
    try {
      const codes = contentBadgeCodes(await this.counters.content(userId));
      await this.sync(userId, 'DISCUSSIONS', codes.DISCUSSIONS);
      await this.sync(userId, 'RESOURCES', codes.RESOURCES);
    } catch (error) {
      this.logger.warn(
        `Content badge evaluation failed for ${userId}: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Brings one category in line with the codes the student qualifies for now.
   * - A code never held is created and notified, exactly once.
   * - A revoked code that qualifies again is restored silently.
   * - A held code that no longer qualifies is revoked, for revocable categories.
   */
  async sync(
    userId: string,
    category: BadgeCategory,
    eligible: readonly string[],
  ): Promise<{ awarded: string[]; restored: string[]; revoked: string[] }> {
    const allowed = new Set(
      eligible.filter((code) => definitionOf(code)?.category === category),
    );
    const existing = await this.prisma.badge.findMany({
      where: { userId, category },
      select: { code: true, revokedAt: true },
    });
    const byCode = new Map(existing.map((row) => [row.code, row]));

    const restored = [...allowed].filter((code) => byCode.get(code)?.revokedAt);
    const revoked = isRevocable(category)
      ? existing
          .filter((row) => !row.revokedAt && !allowed.has(row.code))
          .map((row) => row.code)
      : [];

    const awarded: string[] = [];
    for (const code of allowed) {
      if (byCode.has(code)) continue;
      const meta = definitionOf(code)!;
      try {
        await this.prisma.badge.create({
          data: {
            userId,
            code,
            category,
            audience: meta.audience,
            label: meta.label,
            description: meta.description,
          },
        });
        awarded.push(code);
      } catch (error) {
        // A concurrent evaluation inserted it first: theirs notifies, not ours.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }

    if (restored.length) {
      await this.prisma.badge.updateMany({
        where: { userId, code: { in: restored } },
        data: { revokedAt: null },
      });
    }
    if (revoked.length) {
      await this.prisma.badge.updateMany({
        where: { userId, code: { in: revoked }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    for (const code of awarded) {
      await this.notifications.create({
        userId,
        type:
          category === 'MENTORING'
            ? NotificationType.MENTORING_BADGE
            : NotificationType.BADGE,
        title: 'Badge earned',
        message: definitionOf(code)!.label,
        referenceId: code,
      });
    }

    return { awarded, restored, revoked };
  }
}
