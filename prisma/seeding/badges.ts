import { Prisma } from '@prisma/client';
import {
  BadgeCountersService,
  contentBadgeCodes,
} from '../../src/badges/badge-counters.service';
import { definitionOf } from '../../src/badges/badges.catalogue';
import type { PrismaService } from '../../src/prisma/prisma.service';
import type { Db } from './ledger';

/**
 * Content badges (USEFUL_QUESTION, SHARED_RESOURCE) from the seeded votes and
 * downloads, counted by the same service the API uses so the demo can never
 * show a badge the live rules would not award. Runs after reports, so content
 * a seeded report hid does not count.
 */
export async function seedContentBadges(
  db: Db,
  userIds: string[],
): Promise<number> {
  const counters = new BadgeCountersService(db as unknown as PrismaService);
  const rows: Prisma.BadgeCreateManyInput[] = [];

  for (const userId of userIds) {
    const codes = contentBadgeCodes(await counters.content(userId));
    for (const code of [...codes.DISCUSSIONS, ...codes.RESOURCES]) {
      const meta = definitionOf(code)!;
      rows.push({
        userId,
        code,
        category: meta.category,
        audience: null,
        label: meta.label,
        description: meta.description,
      });
    }
  }

  await db.badge.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}
