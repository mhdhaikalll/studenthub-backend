import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from 'prom-client';
import { buildInfo } from './build-info';

// One registry for the process. It is scraped on METRICS_PORT, never on the API
// port: nginx forwards /api/* to the API, so /metrics there would be public.
export const metricsRegistry = new Registry();

collectDefaultMetrics({ register: metricsRegistry });

export const httpRequests = new Counter({
  name: 'http_requests_total',
  help: 'HTTP requests handled by the API, by route template and status code.',
  labelNames: ['method', 'route', 'status'] as const,
  registers: [metricsRegistry],
});

export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration, by route template.',
  labelNames: ['method', 'route'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
});

const info = buildInfo();
new Gauge({
  name: 'studenthub_build_info',
  help: 'Always 1; the labels say which build is running.',
  labelNames: ['version', 'git_sha', 'image_tag'] as const,
  registers: [metricsRegistry],
}).set(
  { version: info.version, git_sha: info.gitSha, image_tag: info.imageTag },
  1,
);
