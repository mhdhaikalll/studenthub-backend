import { RedisService } from './redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

function build(client: unknown) {
  const redis = { client } as unknown as RedisService;
  return new RedisThrottlerStorage(redis);
}

describe('RedisThrottlerStorage', () => {
  it('falls back to the in-memory store without a client', async () => {
    const storage = build(null);

    const first = await storage.increment('k', 60_000, 2, 60_000, 'default');
    const second = await storage.increment('k', 60_000, 2, 60_000, 'default');

    expect(first.totalHits).toBe(1);
    expect(second.totalHits).toBe(2);
    expect(second.isBlocked).toBe(false);
  });

  it('maps the Lua reply onto the Nest record', async () => {
    const evalMock = jest.fn().mockResolvedValue([3, 42, 1, 60]);
    const storage = build({ eval: evalMock });

    const record = await storage.increment('k', 60_000, 2, 60_000, 'default');

    expect(record).toEqual({
      totalHits: 3,
      timeToExpire: 42,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining('redis.call'),
      2,
      'throttle:default:k',
      'throttle:default:k:block',
      60_000,
      2,
      60_000,
    );
  });

  it('passes the ttl as block duration when blocking is disabled', async () => {
    const evalMock = jest.fn().mockResolvedValue([1, 60, 0, 0]);
    const storage = build({ eval: evalMock });

    await storage.increment('k', 60_000, 100, 0, 'default');

    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining('redis.call'),
      2,
      'throttle:default:k',
      'throttle:default:k:block',
      60_000,
      100,
      60_000,
    );
  });

  it('still limits locally when Redis errors', async () => {
    const storage = build({
      eval: jest.fn().mockRejectedValue(new Error('down')),
    });

    const first = await storage.increment('k', 60_000, 2, 60_000, 'default');
    expect(first.totalHits).toBe(1);
    expect(first.isBlocked).toBe(false);
  });
});
