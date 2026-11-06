import { RedisService } from './redis.service';

// Exercises the null-client path and the Redis path without a live server.
function build() {
  return new RedisService();
}

describe('RedisService without REDIS_URL', () => {
  it('starts with no client so single-instance runs need no Redis', () => {
    const service = build();
    expect(service.client).toBeNull();
  });

  it('no-ops ping and hit', async () => {
    const service = build();
    await expect(service.ping()).resolves.toBeUndefined();
    await expect(service.hit('k', 1000)).resolves.toBeNull();
  });

  it('grants the lock so the scheduler still runs', async () => {
    const service = build();
    await expect(service.acquireLock('k', 1000)).resolves.toBe(true);
  });
});

describe('RedisService with a client', () => {
  function withClient(client: Partial<Record<string, jest.Mock>>) {
    const service = new RedisService();
    (service as unknown as { client: unknown }).client = client;
    return service;
  }

  it('starts the window on the first hit', async () => {
    const incr = jest.fn().mockResolvedValue(1);
    const pexpire = jest.fn().mockResolvedValue(1);
    const service = withClient({ incr, pexpire });

    await expect(service.hit('k', 60_000)).resolves.toBe(1);
    expect(pexpire).toHaveBeenCalledWith('k', 60_000);
  });

  it('does not reset the TTL on later hits', async () => {
    const incr = jest.fn().mockResolvedValue(2);
    const pexpire = jest.fn().mockResolvedValue(1);
    const service = withClient({ incr, pexpire });

    await expect(service.hit('k', 60_000)).resolves.toBe(2);
    expect(pexpire).not.toHaveBeenCalled();
  });

  it('returns null when Redis rejects so the caller can fall back', async () => {
    const service = withClient({
      incr: jest.fn().mockRejectedValue(new Error('down')),
    });
    await expect(service.hit('k', 1000)).resolves.toBeNull();
  });

  it('returns the lock only when SET NX reports OK', async () => {
    const set = jest
      .fn()
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(null);
    const service = withClient({ set });

    await expect(service.acquireLock('k', 1000)).resolves.toBe(true);
    await expect(service.acquireLock('k', 1000)).resolves.toBe(false);
    expect(set).toHaveBeenCalledWith('k', '1', 'PX', 1000, 'NX');
  });

  it('runs the sweep anyway when the lock call throws', async () => {
    const service = withClient({
      set: jest.fn().mockRejectedValue(new Error('down')),
    });
    await expect(service.acquireLock('k', 1000)).resolves.toBe(true);
  });
});
