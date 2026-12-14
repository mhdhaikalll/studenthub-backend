import { PointTransactionType } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';

export type Db = PrismaClient;

export interface LedgerInput {
  userId: string;
  type: PointTransactionType;
  amount: number;
  createdAt: Date;
  resourceId?: string | null;
  checksumSha256?: string | null;
}

export async function appendLedger(
  db: Db,
  entries: LedgerInput[],
): Promise<void> {
  if (!entries.length) {
    return;
  }
  await db.pointTransaction.createMany({
    data: entries.map((entry) => ({
      userId: entry.userId,
      type: entry.type,
      amount: entry.amount,
      // Ordering-dependent, so rebuildBalances() rewrites it once every row exists.
      balanceAfter: 0,
      createdAt: entry.createdAt,
      resourceId: entry.resourceId ?? null,
      checksumSha256: entry.checksumSha256 ?? null,
    })),
  });
}

// User.points must always equal the sum of the user's ledger rows
// (src/points/points.service.ts). The seed writes history first, then derives
// the balance, so no hand-computed number can drift from the ledger.
export async function rebuildBalances(
  db: Db,
  userIds: string[],
): Promise<void> {
  for (const userId of userIds) {
    const rows = await db.pointTransaction.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    let running = 0;
    for (const row of rows) {
      running += row.amount;
      if (row.balanceAfter !== running) {
        await db.pointTransaction.update({
          where: { id: row.id },
          data: { balanceAfter: running },
        });
      }
    }

    await db.user.update({ where: { id: userId }, data: { points: running } });
  }
}
