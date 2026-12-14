import type { NextFunction, Request, Response } from 'express';
import { httpDuration, httpRequests } from './metrics.registry';

// The route label must be the template (/users/:userId), never the raw path:
// one series per id would grow without bound. Unmatched requests share a label.
export function routeLabel(req: Request): string {
  const route = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof route !== 'string') return 'unmatched';
  return `${req.baseUrl ?? ''}${route}` || '/';
}

export function httpMetricsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const started = process.hrtime.bigint();
  res.once('finish', () => {
    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    const route = routeLabel(req);
    httpRequests.inc({
      method: req.method,
      route,
      status: String(res.statusCode),
    });
    httpDuration.observe({ method: req.method, route }, seconds);
  });
  next();
}
