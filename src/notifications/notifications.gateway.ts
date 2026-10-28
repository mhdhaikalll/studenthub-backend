import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Notification } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { JwtPayload } from '../auth/auth.decorators';
import { jwtSecret } from '../auth/jwt.config';
import { corsOrigins } from '../common/cors';
import { PrismaService } from '../prisma/prisma.service';

const REVALIDATE_MS = 5 * 60 * 1000;

interface SocketData {
  userId?: string;
  exp?: number;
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

@WebSocketGateway({
  namespace: '/notifications',
  cors: {
    // Read per handshake: a decorator runs before ConfigModule loads .env.
    origin: (
      origin: string,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, corsOrigins().includes(origin)),
    credentials: true,
  },
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  emitToUser(userId: string, notification: Notification): void {
    this.server?.to(`user:${userId}`).emit('notification:new', notification);
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      await this.authenticate(socket, extractToken(socket));
    } catch {
      this.reject(socket);
    }
  }

  handleDisconnect(socket: Socket): void {
    this.clearTimer(socket);
  }

  private async authenticate(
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

    // Re-read the row so deleted or unverified accounts are rejected.
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, isEmailVerified: true },
    });
    if (!user?.isEmailVerified) {
      throw new Error('account not eligible');
    }

    (socket.data as SocketData).userId = payload.sub;
    (socket.data as SocketData).exp = payload.exp;

    // A refresh must not stack a second timer on the same socket.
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

  // A socket outlives a short access token, so both expiry and account state are rechecked.
  private async revalidate(socket: Socket): Promise<void> {
    const exp = (socket.data as SocketData).exp;
    if (!exp || exp * 1000 <= Date.now()) {
      this.reject(socket);
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: (socket.data as SocketData).userId as string },
      select: { isEmailVerified: true },
    });
    if (!user?.isEmailVerified) {
      this.reject(socket);
    }
  }

  private reject(socket: Socket): void {
    socket.emit('auth:expired');
    socket.disconnect(true);
  }

  private clearTimer(socket: Socket): void {
    const timer = this.timers.get(socket.id);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(socket.id);
    }
  }
}
