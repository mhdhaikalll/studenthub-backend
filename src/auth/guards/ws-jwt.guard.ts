import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Socket } from 'socket.io';
import { SocketAuthService, extractToken } from '../socket-auth.service';

// Throws rather than disconnecting, so every event re-validates the same way.
@Injectable()
export class WsJwtGuard implements CanActivate {
  constructor(private readonly auth: SocketAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const socket = context.switchToWs().getClient<Socket>();
    if (this.auth.userIdOf(socket)) {
      return true;
    }

    try {
      await this.auth.authenticate(socket, extractToken(socket));
      return true;
    } catch {
      throw new UnauthorizedException('Socket not authenticated');
    }
  }
}
