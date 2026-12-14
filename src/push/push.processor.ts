import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PushJob, PushOutcome, PushSender } from './push-sender';
import { PUSH_QUEUE } from './push.constants';

// Deliveries are independent HTTPS calls to different push services, so a few
// run at once; a slow FCM endpoint must not hold up an Apple one.
@Processor(PUSH_QUEUE, { concurrency: 10 })
@Injectable()
export class PushProcessor extends WorkerHost {
  private readonly logger = new Logger(PushProcessor.name);

  constructor(private readonly sender: PushSender) {
    super();
  }

  process(job: Job<PushJob>): Promise<PushOutcome> {
    return this.sender.deliver(job.data);
  }

  // BullMQ rethrows connection errors as worker events; without a listener the
  // process dies on a Redis outage instead of retrying.
  onApplicationBootstrap(): void {
    this.worker.on('error', (error: Error) =>
      this.logger.error(`Push worker: ${error.message}`),
    );
    this.worker.on('failed', (job: Job<PushJob> | undefined, error: Error) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        this.logger.warn(
          `Push gave up for ${job.data.userId} after ${job.attemptsMade} attempts: ${error.message}`,
        );
      }
    });
  }
}
