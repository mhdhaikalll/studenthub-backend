import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SocketAuthService } from '../auth/socket-auth.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsGateway, SocketAuthService],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
