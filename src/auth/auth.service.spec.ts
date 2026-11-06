import { ConflictException, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import type { PointsService } from '../points/points.service';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import type { EmailService } from './email.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed'),
  compare: jest.fn().mockResolvedValue(true),
}));

const REGISTER = {
  email: 'ali@student.uitm.edu.my',
  password: 'Sup3rSecret!',
  fullName: 'Ali',
  studentId: '2023123456',
  program: 'CS',
  yearOfStudy: 2,
};

function build({ existing = null }: { existing?: unknown } = {}) {
  const created = {
    id: 'u1',
    email: REGISTER.email,
    fullName: REGISTER.fullName,
    studentId: REGISTER.studentId,
    program: REGISTER.program,
    yearOfStudy: REGISTER.yearOfStudy,
    bio: null,
    avatarUrl: null,
    interest: [],
    role: 'STUDENT',
    isEmailVerified: false,
    tokenVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const tokenCreate = jest.fn<
    Promise<unknown>,
    [{ data: { token: string } }]
  >();
  tokenCreate.mockResolvedValue({});
  const userCreate = jest.fn<Promise<unknown>, unknown[]>();
  userCreate.mockResolvedValue(created);

  const tx = {
    user: { create: userCreate },
    emailVerificationToken: { create: tokenCreate },
  };

  const findFirst = jest.fn<Promise<unknown>, unknown[]>();
  findFirst.mockResolvedValue(existing);
  const findUnique = jest.fn<Promise<unknown>, unknown[]>();
  const upsert = jest.fn<Promise<unknown>, unknown[]>();
  upsert.mockResolvedValue({});

  const prisma = {
    user: { findFirst, findUnique },
    emailVerificationToken: { upsert },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) =>
      Promise.resolve(fn(tx)),
    ),
  } as unknown as PrismaService;

  const points = {
    grantWelcome: jest.fn<Promise<void>, unknown[]>(),
  } as unknown as PointsService;

  const sendVerification = jest.fn<Promise<void>, [string, string]>();
  sendVerification.mockResolvedValue(undefined);
  const sendPasswordReset = jest.fn<Promise<void>, [string, string]>();
  sendPasswordReset.mockResolvedValue(undefined);
  const email = {
    sendVerification,
    sendPasswordReset,
  } as unknown as EmailService;

  const service = new AuthService(prisma, {} as JwtService, points, email);

  return {
    service,
    prisma,
    tx,
    userCreate,
    tokenCreate,
    upsert,
    findUnique,
    sendVerification,
    sendPasswordReset,
  };
}

describe('AuthService.register', () => {
  it('emails a token that matches the persisted verification row', async () => {
    const { service, tokenCreate, sendVerification } = build();

    await service.register(REGISTER);

    const persisted = tokenCreate.mock.calls[0][0].data.token;
    expect(persisted).toMatch(/^[0-9a-f]{64}$/);
    expect(sendVerification).toHaveBeenCalledWith(REGISTER.email, persisted);
  });

  it('keeps the account committed when delivery fails', async () => {
    const { service, userCreate, sendVerification } = build();
    sendVerification.mockRejectedValue(new Error('smtp down'));

    await expect(service.register(REGISTER)).resolves.toMatchObject({
      id: 'u1',
    });
    expect(userCreate).toHaveBeenCalled();
  });

  it('does not block the response on the mail provider', async () => {
    const { service, sendVerification } = build();
    sendVerification.mockReturnValue(new Promise<void>(() => undefined));

    await service.register(REGISTER);

    // The call was issued, but its promise was never awaited.
    expect(sendVerification).toHaveBeenCalled();
  });

  it('returns one generic conflict for a duplicate email or student ID', async () => {
    const byEmail = build({ existing: { email: REGISTER.email } });
    const byStudentId = build({ existing: { email: 'other@x.my' } });

    const messageOf = async (service: AuthService) => {
      try {
        await service.register(REGISTER);
      } catch (error) {
        expect(error).toBeInstanceOf(ConflictException);
        return (error as ConflictException).message;
      }
      return 'no error';
    };

    expect(await messageOf(byEmail.service)).toBe(
      await messageOf(byStudentId.service),
    );
  });
});

describe('AuthService.resendVerification', () => {
  it('issues a fresh token and emails it for an unverified account', async () => {
    const { service, findUnique, upsert, sendVerification } = build();
    findUnique.mockResolvedValue({
      id: 'u1',
      email: REGISTER.email,
      isEmailVerified: false,
    });

    await service.resendVerification(REGISTER.email);

    const token = (upsert.mock.calls[0][0] as { update: { token: string } })
      .update.token;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(sendVerification).toHaveBeenCalledWith(REGISTER.email, token);
  });

  it('stays silent for an unknown address so it is not an oracle', async () => {
    const { service, findUnique, upsert, sendVerification } = build();
    findUnique.mockResolvedValue(null);

    await expect(service.resendVerification('x@y.my')).resolves.toBeUndefined();
    expect(upsert).not.toHaveBeenCalled();
    expect(sendVerification).not.toHaveBeenCalled();
  });

  it('does not re-issue for an already verified account', async () => {
    const { service, findUnique, upsert } = build();
    findUnique.mockResolvedValue({
      id: 'u1',
      email: REGISTER.email,
      isEmailVerified: true,
    });

    await service.resendVerification(REGISTER.email);
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('AuthService.login', () => {
  const LOGIN = { email: REGISTER.email, password: 'Sup3rSecret!' };

  const verified = {
    id: 'u1',
    email: REGISTER.email,
    passwordHash: 'hashed',
    isEmailVerified: true,
    suspendedUntil: null as Date | null,
    tokenVersion: 0,
  };

  it('rejects a suspended account even with a valid password', async () => {
    const { service, findUnique } = build();
    findUnique.mockResolvedValue({
      ...verified,
      suspendedUntil: new Date(Date.now() + 60_000),
    });

    await expect(service.login(LOGIN)).rejects.toThrow(UnauthorizedException);
  });

  it('logs in once the suspension has expired', async () => {
    const signAsync = jest.fn().mockResolvedValue('token');
    const { service, findUnique } = build();
    (service as unknown as { jwt: unknown }).jwt = { signAsync };
    findUnique.mockResolvedValue({
      ...verified,
      suspendedUntil: new Date(Date.now() - 60_000),
    });

    await expect(service.login(LOGIN)).resolves.toMatchObject({
      accessToken: 'token',
    });
  });
});
