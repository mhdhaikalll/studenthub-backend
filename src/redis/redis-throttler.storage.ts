import { Injectable } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { RedisService } from './redis.service';

type Record = Awaited<ReturnType<ThrottlerStorage['increment']>>;

// Fixed-window counter. The in-memory store is a sliding window, so a burst that
// straddles a window boundary can pass here; acceptable for request throttling.
const INCREMENT = `
if redis.call('EXISTS', KEYS[2]) == 1 then
  return {tonumber(ARGV[2]) + 1, 0, 1, math.ceil(redis.call('PTTL', KEYS[2]) / 1000)}
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  return {hits, math.ceil(ttl / 1000), 1, math.ceil(tonumber(ARGV[3]) / 1000)}
end
return {hits, math.ceil(ttl / 1000), 0, 0}
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  // Used whenever REDIS_URL is unset, so dev and tests need no Redis.
  private readonly memory = new ThrottlerStorageService();

  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<Record> {
    const client = this.redis.client;
    if (client) {
      const base = `throttle:${throttlerName}:${key}`;
      try {
        const [totalHits, timeToExpire, isBlocked, timeToBlockExpire] =
          (await client.eval(
            INCREMENT,
            2,
            base,
            `${base}:block`,
            ttl,
            Math.max(limit, 0),
            blockDuration > 0 ? blockDuration : ttl,
          )) as number[];

        return {
          totalHits,
          timeToExpire,
          isBlocked: isBlocked === 1,
          timeToBlockExpire,
        };
      } catch {
        // A throttler outage must not 500 every route; the local store still limits.
      }
    }

    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }
}
