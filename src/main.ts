import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { corsOrigins } from './common/cors';
import { setupSwagger } from './common/swagger/swagger.config';
import { RedisIoAdapter } from './redis/redis-io.adapter';
import { RedisService } from './redis/redis.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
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
}

void bootstrap();
