import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PointsService } from '../points/points.service';
import { EmailService } from './email.service';
import { LoginDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';

const BCRYPT_ROUNDS = 12;
const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;

export type SafeUser = Omit<
  User,
  'passwordHash' | 'points' | 'tokenVersion' | 'suspendedUntil' | 'deletedAt'
>;

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  studentId: true,
  program: true,
  yearOfStudy: true,
  bio: true,
  avatarUrl: true,
  interest: true,
  role: true,
  isEmailVerified: true,
  createdAt: true,
  updatedAt: true,
} as const;

function newToken(): string {
  return randomBytes(32).toString('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly points: PointsService,
    private readonly email: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<SafeUser> {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { studentId: dto.studentId }] },
      select: { email: true },
    });
    // One message for both cases: a distinct reply is an oracle for whether an
    // address or matric number exists. The owner is told out of band instead.
    if (existing) {
      throw new ConflictException('Account already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const token = newToken();
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          fullName: dto.fullName,
          studentId: dto.studentId,
          program: dto.program,
          yearOfStudy: dto.yearOfStudy,
          // Balance starts at 0 so the WELCOME ledger row is the only source of the 3 points.
          points: 0,
        },
        select: SAFE_USER_SELECT,
      });
      await this.points.grantWelcome(tx, created.id);
      await tx.emailVerificationToken.create({
        data: {
          userId: created.id,
          token,
          expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
        },
      });
      return created;
    });

    // Fire-and-forget: EmailService swallows provider errors, so a slow or
    // broken mail server can neither time out nor roll back the account.
    void this.email.sendVerification(user.email, token).catch(() => undefined);
    return user;
  }

  async login(dto: LoginDto): Promise<{ accessToken: string; user: SafeUser }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (
      !user?.passwordHash ||
      !(await bcrypt.compare(dto.password, user.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!user.isEmailVerified) {
      throw new UnauthorizedException('Verify your email first');
    }
    if (user.suspendedUntil && user.suspendedUntil > new Date()) {
      throw new UnauthorizedException(
        `Account suspended until ${user.suspendedUntil.toISOString()}`,
      );
    }

    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      role: user.role,
      ver: user.tokenVersion,
    });
    return { accessToken, user: this.toSafeUser(user) };
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { token },
    });
    if (!record || record.consumedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired token');
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { isEmailVerified: true },
      }),
    ]);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true },
    });
    if (!user) {
      return;
    }

    await this.prisma.passwordResetToken.deleteMany({
      where: { userId: user.id },
    });
    const token = newToken();
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    void this.email.sendPasswordReset(user.email, token).catch(() => undefined);
  }

  // Without this, a token that expires after 24h (or a lost email) is a
  // permanent lockout. Always reports success so the endpoint is not an oracle.
  async resendVerification(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, isEmailVerified: true },
    });
    if (!user || user.isEmailVerified) {
      return;
    }

    const token = newToken();
    await this.prisma.emailVerificationToken.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        token,
        expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
      },
      update: {
        token,
        expiresAt: new Date(Date.now() + VERIFICATION_TTL_MS),
        consumedAt: null,
      },
    });
    void this.email.sendVerification(user.email, token).catch(() => undefined);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { token: dto.token },
    });
    if (!record || record.consumedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired token');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      }),
    ]);
  }

  private toSafeUser(user: User): SafeUser {
    const { passwordHash, points, tokenVersion, suspendedUntil, ...safe } =
      user;
    void passwordHash;
    void points;
    void tokenVersion;
    void suspendedUntil;
    return safe;
  }
}
