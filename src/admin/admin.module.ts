import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DiscussionsModule } from '../discussions/discussions.module';
import { MENTORING_QUEUE } from '../mentoring/mentoring-processor';
import { MentoringModule } from '../mentoring/mentoring.module';
import { redisUrl } from '../redis/redis.config';
import { StorageModule } from '../storage/storage.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    DiscussionsModule,
    MentoringModule,
    StorageModule,
    // Health reads queue depth, which only exists when Redis is configured.
    ...(redisUrl()
      ? [BullModule.registerQueue({ name: MENTORING_QUEUE })]
      : []),
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
