import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Gauge } from 'prom-client';
import { MENTORING_QUEUE } from '../../mentoring/mentoring.constants';
import { metricsRegistry } from '../../observability/metrics.registry';

const STATES = ['waiting', 'active', 'delayed', 'failed', 'completed'] as const;

/**
 * Exposes mentoring queue depth to Prometheus, read at scrape time so no timer
 * runs. Registered only once per process even if Nest builds the module twice.
 */
@Injectable()
export class QueueMetrics implements OnModuleInit {
  constructor(
    @Optional()
    @InjectQueue(MENTORING_QUEUE)
    private readonly queue?: Queue,
  ) {}

  onModuleInit() {
    const queue = this.queue;
    if (!queue || metricsRegistry.getSingleMetric('bullmq_jobs')) return;
    new Gauge({
      name: 'bullmq_jobs',
      help: 'BullMQ jobs by queue and state.',
      labelNames: ['queue', 'state'] as const,
      registers: [metricsRegistry],
      async collect() {
        try {
          const counts = await queue.getJobCounts(...STATES);
          for (const state of STATES) {
            this.set({ queue: MENTORING_QUEUE, state }, counts[state] ?? 0);
          }
        } catch {
          // Redis down: leave the series absent rather than report zero jobs.
          this.reset();
        }
      },
    });
  }
}
