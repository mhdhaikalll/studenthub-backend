import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { corsOrigins } from './common/cors';
import { setupSwagger } from './common/swagger/swagger.config';
import { httpMetricsMiddleware } from './observability/http-metrics.middleware';
import { startMetricsServer } from './observability/metrics.server';
import { RedisIoAdapter } from './redis/redis-io.adapter';
import { RedisService } from './redis/redis.service';

// Express `trust proxy`. Behind the reverse proxy every request arrives from the
// proxy's container address, so req.ip (and with it anonymous rate limiting) is
// wrong unless the private hops in front of the API are trusted. The default
// trusts loopback and private ranges, which covers cloudflared -> nginx -> API on
// a Docker network; the API must then never be reachable directly from the
// internet. Override with false, true, a hop count or an Express trust list.
function trustProxy(): boolean | number | string {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw) return 'loopback, uniquelocal';
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', trustProxy());
  // Before any route is registered, so every request is timed, rejected ones included.
  app.use(httpMetricsMiddleware);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableCors({ origin: corsOrigins(), credentials: true });

  // Without REDIS_URL the default in-memory adapter keeps single-instance dev working.
  const redis = app.get(RedisService);
  const sub = redis.duplicate();
  if (redis.client && sub) {
    app.useWebSocketAdapter(new RedisIoAdapter(app, redis.client, sub));
  }

  setupSwagger(app);
  await app.listen(process.env.PORT ?? 3000);
  startMetricsServer();
}

void bootstrap();
