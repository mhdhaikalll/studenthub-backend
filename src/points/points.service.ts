import { Injectable } from '@nestjs/common';
import { PointTransactionType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const WELCOME_POINTS = 3;

@Injectable()
export class PointsService {
  constructor(private readonly prisma: PrismaService) {}

  // Must run inside the caller's transaction so balance and ledger commit together.
  async grantWelcome(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { points: { increment: WELCOME_POINTS } },
    });
    await tx.pointTransaction.create({
      data: {
        userId,
        type: PointTransactionType.WELCOME,
        amount: WELCOME_POINTS,
        balanceAfter: WELCOME_POINTS,
      },
    });
  }
}
