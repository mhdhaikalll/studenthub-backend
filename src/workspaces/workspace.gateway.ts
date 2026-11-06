import { Logger, UseGuards } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { WsJwtGuard } from '../auth/guards/ws-jwt.guard';
import { SocketAuthService, extractToken } from '../auth/socket-auth.service';
import { corsOrigins } from '../common/cors';
import { RedisService } from '../redis/redis.service';
import {
  MESSAGE_RATE_WINDOW_MS,
  withinMessageBudget,
} from './workspace.policy';
import { WorkspacesService } from './workspaces.service';

@WebSocketGateway({
  namespace: '/workspace',
  cors: {
    // Read per handshake: a decorator runs before ConfigModule loads .env.
    origin: (
      origin: string,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, corsOrigins().includes(origin)),
    credentials: true,
  },
})
export class WorkspaceGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(WorkspaceGateway.name);
  private readonly budgets = new Map<
    string,
    { count: number; resetAt: number }
  >();

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly auth: SocketAuthService,
    private readonly workspaces: WorkspacesService,
    private readonly redis: RedisService,
  ) {
    // REST writes must reach socket clients, so the service emits through here.
    this.workspaces.setBroadcaster({
      message: (workspaceId, message) => {
        this.server
          ?.to(`workspace:${workspaceId}`)
          .emit('workspace:message:new', message);
      },
      memberRemoved: (workspaceId, userId) => {
        void this.evict(userId, workspaceId);
      },
    });
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      await this.auth.authenticate(socket, extractToken(socket));
    } catch {
      socket.emit('auth:expired');
      socket.disconnect(true);
      return;
    }

    // Rooms are joined explicitly, never automatically, so membership is always checked.
    socket.on(
      'workspace:join',
      (body: { workspaceId?: unknown } | undefined) => {
        void this.joinRoom(socket, body?.workspaceId);
      },
    );
    socket.on(
      'workspace:leave',
      (body: { workspaceId?: unknown } | undefined) => {
        if (typeof body?.workspaceId === 'string') {
          void socket.leave(`workspace:${body.workspaceId}`);
        }
      },
    );
  }

  handleDisconnect(socket: Socket): void {
    this.auth.forget(socket);
    const userId = this.auth.userIdOf(socket);
    if (userId) {
      this.budgets.delete(userId);
    }
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage('workspace:message')
  async onMessage(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { workspaceId?: string; content?: string },
  ) {
    const userId = this.auth.userIdOf(socket);
    if (!userId) {
      return { ok: false, error: 'unauthenticated' };
    }
    if (!(await this.withinBudget(userId))) {
      return { ok: false, error: 'rate_limited' };
    }

    const workspaceId = body?.workspaceId;
    const content = body?.content;
    if (typeof workspaceId !== 'string' || typeof content !== 'string') {
      return { ok: false, error: 'invalid_payload' };
    }

    try {
      // Same code path as REST, so persistence and broadcast cannot diverge.
      const message = await this.workspaces.createMessage(workspaceId, userId, {
        content,
      });
      return { ok: true, message };
    } catch (error) {
      this.logger.debug(`Socket message rejected: ${(error as Error).message}`);
      return { ok: false, error: 'rejected' };
    }
  }

  private async joinRoom(socket: Socket, workspaceId: unknown) {
    const userId = this.auth.userIdOf(socket);
    if (!userId || typeof workspaceId !== 'string') {
      return;
    }

    // Never join without an explicit membership check.
    if (await this.workspaces.isMember(workspaceId, userId)) {
      await socket.join(`workspace:${workspaceId}`);
    }
  }

  private async evict(userId: string, workspaceId: string) {
    const sockets = await this.server?.in(`user:${userId}`).fetchSockets();
    for (const socket of sockets ?? []) {
      socket.leave(`workspace:${workspaceId}`);
      socket.emit('workspace:revoked', { workspaceId });
    }
  }

  // Keyed by user, not socket, so opening more tabs cannot widen the budget.
  private async withinBudget(userId: string): Promise<boolean> {
    const shared = await this.redis.hit(
      `wsmsg:${userId}`,
      MESSAGE_RATE_WINDOW_MS,
    );
    if (shared !== null) {
      return withinMessageBudget(shared);
    }

    // Redis is optional, so the single-instance budget stays as the fallback.
    const now = Date.now();
    const budget = this.budgets.get(userId);

    if (!budget || budget.resetAt <= now) {
      this.budgets.set(userId, {
        count: 1,
        resetAt: now + MESSAGE_RATE_WINDOW_MS,
      });
      return true;
    }
    if (!withinMessageBudget(budget.count + 1)) {
      return false;
    }
    budget.count += 1;
    return true;
  }
}
