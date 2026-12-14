import { Injectable, Logger } from '@nestjs/common';
import { BadgeCountersService } from '../badges/badge-counters.service';
import { BadgesService } from '../badges/badges.service';
import { badgeCodesFor } from './mentoring.util';

/**
 * The mentoring view of the shared badge system (src/badges). Kept so the
 * mentoring services and the /mentoring/badges endpoints did not change when
 * MentoringBadge became Badge (docs/changes/2026-12-09-general-badges.md).
 */
@Injectable()
export class MentoringBadgeService {
  private readonly logger = new Logger(MentoringBadgeService.name);

  constructor(
    private readonly badges: BadgesService,
    private readonly counters: BadgeCountersService,
  ) {}

  catalogue() {
    return this.badges
      .catalogue()
      .filter((entry) => entry.category === 'MENTORING');
  }

  mine(userId: string) {
    return this.badges.mine(userId, 'MENTORING');
  }

  // Idempotent: mentoring badges are never revoked, only awarded once.
  async evaluate(userId: string) {
    try {
      const codes = badgeCodesFor(await this.counters.mentoring(userId));
      await this.badges.sync(userId, 'MENTORING', codes);
    } catch (error) {
      // Badge evaluation is never worth failing the transaction that triggered it.
      this.logger.warn(
        `Badge evaluation failed for ${userId}: ${(error as Error).message}`,
      );
    }
  }
}
