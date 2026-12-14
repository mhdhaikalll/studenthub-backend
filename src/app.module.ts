import './env';

import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UserThrottlerGuard } from './common/user-throttler.guard';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { BadgesModule } from './badges/badges.module';
import { DiscussionsModule } from './discussions/discussions.module';
import { MentoringModule } from './mentoring/mentoring.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PersonalizationModule } from './personalization/personalization.module';
import { PlannerModule } from './planner/planner.module';
import { PointsModule } from './points/points.module';
import { PrismaModule } from './prisma/prisma.module';
import { PushModule } from './push/push.module';
import { redisUrl } from './redis/redis.config';
import { RedisModule } from './redis/redis.module';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage';
import { ReportsModule } from './reports/reports.module';
import { ResourcesModule } from './resources/resources.module';
import { UsersModule } from './users/users.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: 60_000, limit: 100 }],
        storage,
      }),
    }),
    PrismaModule,
    RedisModule,
    ...(redisUrl()
      ? [
          BullModule.forRoot({
            // BullMQ needs unlimited retries: it rejects queued blocking commands
            // otherwise, which surfaces as an unhandled worker error on an outage.
            connection: { url: redisUrl(), maxRetriesPerRequest: null },
          }),
        ]
      : []),
    PointsModule,
    BadgesModule,
    AuthModule,
    AdminModule,
    UsersModule,
    NotificationsModule,
    PushModule,
    PersonalizationModule,
    DiscussionsModule,
    ReportsModule,
    ResourcesModule,
    MentoringModule,
    PlannerModule,
    WorkspacesModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Per account when a valid token is present, per client IP otherwise.
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
