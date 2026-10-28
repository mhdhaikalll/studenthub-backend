import { Injectable, Logger } from '@nestjs/common';
import { PointTransactionType, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DOWNLOAD_COST,
  UPLOAD_REWARD,
  WELCOME_POINTS,
} from './points.constants';

export { DOWNLOAD_COST, UPLOAD_REWARD, WELCOME_POINTS };

export class InsufficientPointsError extends Error {
  constructor(
    readonly required: number,
    readonly balance: number,
  ) {
    super('Insufficient points');
  }
}

@Injectable()
export class PointsService {
  private readonly logger = new Logger(PointsService.name);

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

  // The unique (userId, checksumSha256) index makes this fire once per file per user.
  async rewardUpload(
    tx: Prisma.TransactionClient,
    userId: string,
    resourceId: string,
    checksumSha256: string,
  ): Promise<void> {
    const { role } = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { role: true },
    });
    if (role !== Role.STUDENT) {
      return;
    }

    // Ledger insert first: a duplicate raises P2002 before the balance is touched.
    try {
      await tx.pointTransaction.create({
        data: {
          userId,
          type: PointTransactionType.UPLOAD_REWARD,
          amount: UPLOAD_REWARD,
          balanceAfter: 0,
          resourceId,
          checksumSha256,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return;
      }
      throw error;
    }

    const user = await tx.user.update({
      where: { id: userId },
      data: { points: { increment: UPLOAD_REWARD } },
      select: { points: true },
    });
    await tx.pointTransaction.updateMany({
      where: { userId, checksumSha256 },
      data: { balanceAfter: user.points },
    });
  }

  // Conditional decrement in SQL, so two concurrent downloads cannot overdraw.
  async chargeDownload(
    tx: Prisma.TransactionClient,
    userId: string,
    resourceId: string,
  ) {
    const decremented = await tx.user.updateMany({
      where: { id: userId, points: { gte: DOWNLOAD_COST } },
      data: { points: { decrement: DOWNLOAD_COST } },
    });

    if (!decremented.count) {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { points: true },
      });
      throw new InsufficientPointsError(DOWNLOAD_COST, user?.points ?? 0);
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { points: true },
    });
    await tx.pointTransaction.create({
      data: {
        userId,
        type: PointTransactionType.DOWNLOAD,
        amount: -DOWNLOAD_COST,
        balanceAfter: user?.points ?? 0,
        resourceId,
      },
    });

    return user?.points ?? 0;
  }
}
