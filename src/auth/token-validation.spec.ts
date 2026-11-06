import { UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { JwtPayload } from './auth.decorators';
import { validateClaims } from './token-validation';

function build(user: unknown) {
  const findUnique = jest.fn().mockResolvedValue(user);
  const prisma = { user: { findUnique } } as unknown as PrismaService;

  return { prisma, findUnique };
}

const validUser = {
  id: 'u1',
  role: Role.STUDENT,
  isEmailVerified: true,
  tokenVersion: 0,
  suspendedUntil: null as Date | null,
};

describe('validateClaims', () => {
  it('returns the current role from the database, not the token', async () => {
    const { prisma } = build(validUser);

    await expect(
      validateClaims(prisma, { sub: 'u1', role: Role.ADMIN, ver: 0 }),
    ).resolves.toEqual({ id: 'u1', role: Role.STUDENT });
  });

  it('rejects a token issued before the role changed', async () => {
    const { prisma } = build({ ...validUser, tokenVersion: 1 });

    await expect(
      validateClaims(prisma, { sub: 'u1', role: Role.ADMIN, ver: 0 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a token for a deleted user', async () => {
    const { prisma } = build(null);

    await expect(
      validateClaims(prisma, { sub: 'gone', role: Role.STUDENT, ver: 0 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a token for an account whose verification was revoked', async () => {
    const { prisma } = build({ ...validUser, isEmailVerified: false });

    await expect(
      validateClaims(prisma, { sub: 'u1', role: Role.STUDENT, ver: 0 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a legacy token with no version claim', async () => {
    const { prisma } = build(validUser);

    await expect(
      validateClaims(prisma, {
        sub: 'u1',
        role: Role.STUDENT,
      } as JwtPayload),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('selects only the fields it needs, never the hash', async () => {
    const { prisma, findUnique } = build(validUser);
    await validateClaims(prisma, { sub: 'u1', role: Role.STUDENT, ver: 0 });

    const calls = findUnique.mock.calls as [
      { select: Record<string, unknown> },
    ][];
    expect(calls[0][0].select).not.toHaveProperty('passwordHash');
  });

  it('rejects a suspended account until the lock expires', async () => {
    const { prisma } = build({
      ...validUser,
      suspendedUntil: new Date(Date.now() + 60_000),
    });

    await expect(
      validateClaims(prisma, { sub: 'u1', role: Role.STUDENT, ver: 0 }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('accepts an account whose lock already expired', async () => {
    const { prisma } = build({
      ...validUser,
      suspendedUntil: new Date(Date.now() - 60_000),
    });

    await expect(
      validateClaims(prisma, { sub: 'u1', role: Role.STUDENT, ver: 0 }),
    ).resolves.toEqual({ id: 'u1', role: Role.STUDENT });
  });
});
