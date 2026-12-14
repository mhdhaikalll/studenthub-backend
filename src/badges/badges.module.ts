import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { BadgeCountersService } from './badge-counters.service';
import { BadgesController } from './badges.controller';
import { BadgesService } from './badges.service';

@Module({
  imports: [NotificationsModule],
  controllers: [BadgesController],
  providers: [BadgesService, BadgeCountersService],
  exports: [BadgesService, BadgeCountersService],
})
export class BadgesModule {}
