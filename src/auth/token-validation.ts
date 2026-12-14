import { UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, JwtPayload } from './auth.decorators';

// A token is only a claim about the past. Every request re-reads the account so
// a demotion, deletion, verification revocation or password reset takes effect
// immediately instead of waiting for the 7d expiry.
export async function validateClaims(
  prisma: PrismaService,
  payload: JwtPayload,
): Promise<AuthUser> {
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      role: true,
      isEmailVerified: true,
      tokenVersion: true,
      suspendedUntil: true,
      deletedAt: true,
    },
  });

  if (!user || user.deletedAt || !user.isEmailVerified) {
    throw new UnauthorizedException();
  }
  // A moderation lock is a timestamp, not a flag: no job is needed to lift it.
  if (user.suspendedUntil && user.suspendedUntil > new Date()) {
    throw new UnauthorizedException('Account suspended');
  }
  // Legacy tokens carry no version and cannot prove they predate a revocation.
  if (payload.ver === undefined || payload.ver !== user.tokenVersion) {
    throw new UnauthorizedException();
  }

  return { id: user.id, role: user.role };
}
