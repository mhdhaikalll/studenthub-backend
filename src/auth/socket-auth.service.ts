import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Socket } from 'socket.io';
import { JwtPayload } from './auth.decorators';
import { jwtSecret } from './jwt.config';
import { PrismaService } from '../prisma/prisma.service';

export const REVALIDATE_MS = 5 * 60 * 1000;

interface SocketData {
  userId?: string;
  exp?: number;
  ver?: number;
}

export function extractToken(socket: Socket): string | undefined {
  const fromAuth = (socket.handshake.auth as { token?: unknown } | undefined)
    ?.token;
  if (typeof fromAuth === 'string' && fromAuth) {
    return fromAuth;
  }

  const header = socket.handshake.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

// One implementation for every namespace, so HTTP and sockets verify identically.
@Injectable()
export class SocketAuthService {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  // Returns the authenticated user id, joining the private user room exactly once.
  async authenticate(
    socket: Socket,
    token: string | undefined,
    expectUserId?: string,
  ) {
    if (!token) {
      throw new Error('missing token');
    }

    const payload = await this.jwt.verifyAsync<JwtPayload & { exp?: number }>(
      token,
      {
        secret: jwtSecret(),
      },
    );
    if (expectUserId && payload.sub !== expectUserId) {
      throw new Error('token belongs to another user');
    }

    // Re-read the row so deleted or unverified accounts are rejected, and so a
    // revoked token version cannot keep a socket alive.
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        isEmailVerified: true,
        tokenVersion: true,
        suspendedUntil: true,
      },
    });
    if (!user?.isEmailVerified) {
      throw new Error('account not eligible');
    }
    if (user.suspendedUntil && user.suspendedUntil > new Date()) {
      throw new Error('account suspended');
    }
    if (payload.ver === undefined || payload.ver !== user.tokenVersion) {
      throw new Error('token revoked');
    }

    const data = socket.data as SocketData;
    data.userId = payload.sub;
    data.exp = payload.exp;
    data.ver = payload.ver;

    // A refresh must not stack a second timer or re-join the room.
    if (!this.timers.has(socket.id)) {
      await socket.join(`user:${payload.sub}`);
      const timer = setInterval(
        () => void this.revalidate(socket),
        REVALIDATE_MS,
      );
      timer.unref?.();
      this.timers.set(socket.id, timer);

      socket.on('auth:refresh', (body: { token?: string } | undefined) => {
        void this.authenticate(socket, body?.token, payload.sub).catch(() =>
          this.reject(socket),
        );
      });
    }

    return payload.sub;
  }

  userIdOf(socket: Socket): string | undefined {
    return (socket.data as SocketData).userId;
  }

  // A socket outlives a short access token, so expiry, account state and the
  // token version are rechecked.
  private async revalidate(socket: Socket): Promise<void> {
    const data = socket.data as SocketData;
    if (!data.exp || data.exp * 1000 <= Date.now() || !data.userId) {
      this.reject(socket);
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: data.userId },
      select: {
        isEmailVerified: true,
        tokenVersion: true,
        suspendedUntil: true,
      },
    });
    if (
      !user?.isEmailVerified ||
      (user.suspendedUntil && user.suspendedUntil > new Date()) ||
      data.ver === undefined ||
      data.ver !== user.tokenVersion
    ) {
      this.reject(socket);
    }
  }

  private reject(socket: Socket): void {
    socket.emit('auth:expired');
    socket.disconnect(true);
  }

  forget(socket: Socket): void {
    const timer = this.timers.get(socket.id);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(socket.id);
    }
  }
}
