import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { redisUrl } from './redis.config';

// INCR and PEXPIRE must be one step: two round-trips can leave a key with no TTL
// if the process dies between them, which would throttle that user forever.
const HIT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n
`;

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

  get configured(): boolean {
    return this.client !== null;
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
      return (await this.client.eval(HIT, 1, key, windowMs)) as number;
    } catch {
      return null;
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
