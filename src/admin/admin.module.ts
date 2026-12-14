import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DiscussionsModule } from '../discussions/discussions.module';
import { MENTORING_QUEUE } from '../mentoring/mentoring.constants';
import { MentoringModule } from '../mentoring/mentoring.module';
import { redisUrl } from '../redis/redis.config';
import { ResourcesModule } from '../resources/resources.module';
import { StorageModule } from '../storage/storage.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { PrometheusClient } from './system/prometheus.client';
import { QueueMetrics } from './system/queue-metrics';
import { SystemInfoService } from './system/system-info.service';
import { SystemInfraService } from './system/system-infra.service';

@Module({
  imports: [
    DiscussionsModule,
    MentoringModule,
    ResourcesModule,
    StorageModule,
    // Health reads queue depth, which only exists when Redis is configured.
    ...(redisUrl()
      ? [BullModule.registerQueue({ name: MENTORING_QUEUE })]
      : []),
  ],
  controllers: [AdminController],
  providers: [
    AdminService,
    PrometheusClient,
    SystemInfraService,
    SystemInfoService,
    QueueMetrics,
  ],
})
export class AdminModule {}
