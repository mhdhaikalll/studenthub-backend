import { DOWNLOAD_COST } from '../../src/points/points.constants';
import type { SeededUser } from './users';
import type { SeededResource } from './resources';
import type { Rng } from './random';
import { appendLedger, Db, rebuildBalances } from './ledger';

const tagOf = (user: SeededUser) => user.interest[0]?.replace(/^#/, '');

// Bookmarks and paid downloads are both affinity signals
// (src/personalization/personalization.service.ts), so they are chosen by the
// student's own tag rather than at random.
export async function seedLibraryActivity(
  db: Db,
  rng: Rng,
  students: SeededUser[],
  resources: SeededResource[],
): Promise<void> {
  const bookmarks: { resourceId: string; userId: string; createdAt: Date }[] =
    [];
  const downloadRows: {
    userId: string;
    resourceId: string;
    createdAt: Date;
    pointsCharged: number;
  }[] = [];

  for (const student of students) {
    if (!rng.chance(0.7)) {
      continue;
    }
    const tag = tagOf(student);
    const own = resources.filter(
      (resource) => resource.uploaderId === student.id,
    );
    const ownIds = new Set(own.map((resource) => resource.id));
    const matching = resources.filter(
      (resource) =>
        resource.tags.includes(tag ?? '') && !ownIds.has(resource.id),
    );
    const pool = matching.length
      ? matching
      : resources.filter((r) => !ownIds.has(r.id));

    const bookmarked = rng.sample(pool, rng.int(1, 3));
    for (const resource of bookmarked) {
      bookmarks.push({
        resourceId: resource.id,
        userId: student.id,
        createdAt: new Date(
          resource.createdAt.getTime() + rng.int(1, 72) * 3_600_000,
        ),
      });
    }

    const downloaded = rng.chance(0.55) ? rng.sample(pool, 1) : [];
    for (const resource of downloaded) {
      if (
        bookmarks.some(
          (b) => b.userId === student.id && b.resourceId === resource.id,
        )
      ) {
        continue;
      }
      downloadRows.push({
        userId: student.id,
        resourceId: resource.id,
        createdAt: new Date(
          resource.createdAt.getTime() + rng.int(1, 96) * 3_600_000,
        ),
        pointsCharged: DOWNLOAD_COST,
      });
    }
  }

  await db.resourceBookmark.createMany({
    data: bookmarks,
    skipDuplicates: true,
  });
  await db.resourceDownload.createMany({
    data: downloadRows,
    skipDuplicates: true,
  });

  // Downloads are the only negative ledger rows; uploaders and admins read free
  // (README), so a self-download would be an unreachable state and is never seeded.
  await appendLedger(
    db,
    downloadRows.map((row) => ({
      userId: row.userId,
      type: 'DOWNLOAD' as const,
      amount: -DOWNLOAD_COST,
      createdAt: row.createdAt,
      resourceId: row.resourceId,
    })),
  );

  await rebuildBalances(
    db,
    students.map((student) => student.id),
  );
}
