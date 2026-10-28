import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Notification } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { SocketAuthService, extractToken } from '../auth/socket-auth.service';
import { corsOrigins } from '../common/cors';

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

  constructor(private readonly auth: SocketAuthService) {}

  emitToUser(userId: string, notification: Notification): void {
    this.server?.to(`user:${userId}`).emit('notification:new', notification);
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      await this.auth.authenticate(socket, extractToken(socket));
    } catch {
      socket.emit('auth:expired');
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket): void {
    this.auth.forget(socket);
  }
}
