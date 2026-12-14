import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BadgesModule } from '../badges/badges.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PersonalizationModule } from '../personalization/personalization.module';
import { redisUrl } from '../redis/redis.config';
import { ReportsModule } from '../reports/reports.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { MENTORING_QUEUE } from './mentoring.constants';
import { MentoringProcessor } from './mentoring-processor';
import { MentoringAdminController } from './mentoring-admin.controller';
import { MentoringBadgeService } from './mentoring-badge.service';
import { MentoringChatService } from './mentoring-chat.service';
import { MentoringExpiryService } from './mentoring-expiry.service';
import { MentoringProfileController } from './mentoring-profile.controller';
import { MentoringProfileService } from './mentoring-profile.service';
import { MentoringRequestController } from './mentoring-request.controller';
import { MentoringRequestService } from './mentoring-request.service';
import { MentoringSafetyService } from './mentoring-safety.service';
import { MentoringSessionService } from './mentoring-session.service';
import { MentoringSpaceController } from './mentoring-space.controller';
import { MentoringSpaceService } from './mentoring-space.service';

// BullMQ is registered only when Redis is configured; otherwise the expiry
// service falls back to its own interval, so dev needs no Redis or queue token.
const queue = redisUrl()
  ? [BullModule.registerQueue({ name: MENTORING_QUEUE })]
  : [];

@Module({
  imports: [
    BadgesModule,
    NotificationsModule,
    PersonalizationModule,
    ReportsModule,
    WorkspacesModule,
    ...queue,
  ],
  controllers: [
    MentoringProfileController,
    MentoringRequestController,
    MentoringSpaceController,
    MentoringAdminController,
  ],
  providers: [
    MentoringProfileService,
    MentoringRequestService,
    MentoringSpaceService,
    MentoringSessionService,
    MentoringSafetyService,
    MentoringBadgeService,
    MentoringChatService,
    MentoringExpiryService,
    ...(redisUrl() ? [MentoringProcessor] : []),
  ],
  exports: [
    MentoringExpiryService,
    ...(redisUrl() ? [MentoringProcessor] : []),
  ],
})
export class MentoringModule {}
