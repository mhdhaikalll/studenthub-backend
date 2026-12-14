import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { redisUrl } from '../redis/redis.config';
import { PUSH_ATTEMPTS, PUSH_BACKOFF_MS, PUSH_QUEUE } from './push.constants';
import { PushController } from './push.controller';
import { PushProcessor } from './push.processor';
import { PushSender } from './push-sender';
import { PushService } from './push.service';

// BullMQ is registered only when Redis is configured; without it PushService
// delivers inline, so local dev needs no Redis or queue token.
const queue = redisUrl()
  ? [
      BullModule.registerQueue({
        name: PUSH_QUEUE,
        defaultJobOptions: {
          attempts: PUSH_ATTEMPTS,
          backoff: { type: 'exponential', delay: PUSH_BACKOFF_MS },
          removeOnComplete: true,
          // Failed jobs carry notification text: keep a day for debugging, no more.
          removeOnFail: { age: 60 * 60 * 24, count: 100 },
        },
      }),
    ]
  : [];

@Module({
  imports: [...queue],
  controllers: [PushController],
  providers: [PushService, PushSender, ...(redisUrl() ? [PushProcessor] : [])],
  exports: [PushService],
})
export class PushModule {}
