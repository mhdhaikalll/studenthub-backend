import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { MentoringExpiryService } from './mentoring-expiry.service';

export const MENTORING_QUEUE = 'mentoring';
const SWEEP_JOB = 'sweep';
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

// The worker half. BullMQ deduplicates the repeat across replicas, so no lock is needed.
@Processor(MENTORING_QUEUE)
@Injectable()
export class MentoringProcessor extends WorkerHost {
  private readonly logger = new Logger(MentoringProcessor.name);

  constructor(
    private readonly expiry: MentoringExpiryService,
    @InjectQueue(MENTORING_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  process(): Promise<unknown> {
    return this.expiry.sweep();
  }

  // BullMQ rethrows connection errors as worker events; without a listener the
  // process dies on a Redis outage instead of retrying.
  onApplicationBootstrap(): void {
    this.worker.on('error', (error: Error) =>
      this.logger.error(`Mentoring worker: ${error.message}`),
    );
  }

  // A stable jobId refreshes the schedule on boot instead of stacking a new one.
  async onModuleInit(): Promise<void> {
    try {
      await this.queue.add(
        SWEEP_JOB,
        {},
        {
          jobId: SWEEP_JOB,
          repeat: { every: SWEEP_INTERVAL_MS },
          removeOnComplete: 100,
          removeOnFail: 100,
        },
      );
    } catch (error) {
      // Redis being down must not abort boot; the worker retries once it reconnects.
      this.logger.error(
        `Could not schedule the mentoring sweep: ${(error as Error).message}`,
      );
    }
  }
}
