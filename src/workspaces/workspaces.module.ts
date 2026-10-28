import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WsJwtGuard } from '../auth/guards/ws-jwt.guard';
import { SocketAuthService } from '../auth/socket-auth.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PersonalizationModule } from '../personalization/personalization.module';
import { WorkspaceGateway } from './workspace.gateway';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

@Module({
  imports: [AuthModule, NotificationsModule, PersonalizationModule],
  controllers: [WorkspacesController],
  providers: [
    WorkspacesService,
    WorkspaceGateway,
    SocketAuthService,
    WsJwtGuard,
  ],
  exports: [WorkspacesService],
})
export class WorkspacesModule {}
