import { RedisService } from './redis.service';

// Exercises the null-client path and the Redis path without a live server.
function build() {
  return new RedisService();
}

describe('RedisService without REDIS_URL', () => {
  it('starts with no client so single-instance runs need no Redis', () => {
    const service = build();
    expect(service.client).toBeNull();
    expect(service.configured).toBe(false);
  });

  it('no-ops ping and hit', async () => {
    const service = build();
    await expect(service.ping()).resolves.toBeUndefined();
    await expect(service.hit('k', 1000)).resolves.toBeNull();
  });
});

describe('RedisService with a client', () => {
  function withClient(client: Partial<Record<string, jest.Mock>>) {
    const service = new RedisService();
    (service as unknown as { client: unknown }).client = client;
    return service;
  }

  it('reports itself configured', () => {
    expect(withClient({}).configured).toBe(true);
  });

  it('increments and sets the TTL in one atomic script', async () => {
    const evalMock = jest.fn().mockResolvedValue(1);
    const service = withClient({ eval: evalMock });

    await expect(service.hit('k', 60_000)).resolves.toBe(1);
    // One eval call means no window where the key exists without an expiry.
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining('PEXPIRE'),
      1,
      'k',
      60_000,
    );
  });

  it('returns null when Redis rejects so the caller can fall back', async () => {
    const service = withClient({
      eval: jest.fn().mockRejectedValue(new Error('down')),
    });
    await expect(service.hit('k', 1000)).resolves.toBeNull();
  });
});
