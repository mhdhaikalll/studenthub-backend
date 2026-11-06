import { Logger, OnApplicationShutdown } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { redisUrl } from './redis.config';

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly clients: Redis[] = [];
  readonly client: Redis | null;

  constructor() {
    const url = redisUrl();
    this.client = url ? this.create(url) : null;
  }

  // A subscriber connection cannot run normal commands, and it must keep retrying:
  // a rejected subscribe is an unhandled rejection that kills the process.
  duplicate(): Redis | null {
    return this.client
      ? this.create(redisUrl()!, { maxRetriesPerRequest: null })
      : null;
  }

  async ping(): Promise<void> {
    await this.client?.ping();
  }

  // Returns the hit count for a fixed window, or null when Redis is unavailable
  // so the caller can fall back to its own counter.
  async hit(key: string, windowMs: number): Promise<number | null> {
    if (!this.client) {
      return null;
    }
    try {
      const count = await this.client.incr(key);
      if (count === 1) {
        await this.client.pexpire(key, windowMs);
      }
      return count;
    } catch {
      return null;
    }
  }

  // Returns true only if this process won the lock; the TTL bounds a crashed holder.
  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    if (!this.client) {
      return true;
    }
    try {
      return (await this.client.set(key, '1', 'PX', ttlMs, 'NX')) === 'OK';
    } catch {
      // Redis down: overlapping sweeps are idempotent, so refusing to run is worse.
      return true;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(
      this.clients.map((client) => client.quit().catch(() => 0)),
    );
  }

  private create(url: string, overrides: Record<string, unknown> = {}): Redis {
    const client = new Redis(url, { maxRetriesPerRequest: 3, ...overrides });
    // ioredis rethrows on an unhandled 'error' event, which would kill the process.
    client.on('error', (error: Error) =>
      this.logger.error(`Redis: ${error.message}`),
    );
    this.clients.push(client);
    return client;
  }
}
