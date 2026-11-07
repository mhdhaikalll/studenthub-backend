import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlannerController } from './planner.controller';
import { PlannerReminderService } from './planner-reminder.service';
import { PlannerService } from './planner.service';

@Module({
  imports: [NotificationsModule],
  controllers: [PlannerController],
  providers: [PlannerService, PlannerReminderService],
  exports: [PlannerService],
})
export class PlannerModule {}
