import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PersonalizationModule } from '../personalization/personalization.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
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

@Module({
  imports: [NotificationsModule, PersonalizationModule, WorkspacesModule],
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
  ],
  exports: [MentoringExpiryService],
})
export class MentoringModule {}
