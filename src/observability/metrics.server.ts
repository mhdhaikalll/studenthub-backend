import { createServer, Server } from 'http';
import { Logger } from '@nestjs/common';
import { metricsRegistry } from './metrics.registry';

const logger = new Logger('Metrics');

/**
 * Serves the Prometheus exposition on its own port, reachable only on the
 * Docker network. Off unless METRICS_PORT is set, so a dev run opens nothing.
 */
export function startMetricsServer(): Server | null {
  const raw = process.env.METRICS_PORT?.trim();
  if (!raw) return null;
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0) {
    logger.warn(`METRICS_PORT "${raw}" is not a port; metrics are off`);
    return null;
  }

  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url?.split('?')[0] !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    metricsRegistry
      .metrics()
      .then((body) => {
        res.writeHead(200, { 'Content-Type': metricsRegistry.contentType });
        res.end(body);
      })
      .catch(() => res.writeHead(500).end());
  });
  // The API server keeps the process alive; this one must not block shutdown.
  server.unref();
  server.listen(port, () => logger.log(`metrics on :${port}/metrics`));
  return server;
}
