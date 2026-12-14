import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { UserThrottlerGuard } from './user-throttler.guard';

const SECRET = 'test-secret-at-least-16-chars';

class TestGuard extends UserThrottlerGuard {
  tracker(req: Record<string, any>) {
    return this.getTracker(req);
  }
}

function build() {
  return new TestGuard(
    { throttlers: [{ ttl: 60_000, limit: 100 }] },
    new ThrottlerStorageService(),
    new Reflector(),
  );
}

function sign(payload: object, secret = SECRET) {
  return new JwtService({ secret }).sign(payload);
}

describe('UserThrottlerGuard', () => {
  const previous = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = SECRET;
  });

  afterAll(() => {
    process.env.JWT_SECRET = previous;
  });

  it('keys a request with a valid token by account, not by IP', async () => {
    const token = sign({ sub: 'user-1', role: 'STUDENT', ver: 0 });
    const guard = build();

    // Same proxy IP, two students: separate buckets.
    const a = await guard.tracker({
      ip: '172.18.0.5',
      headers: { authorization: `Bearer ${token}` },
    });
    const b = await guard.tracker({
      ip: '172.18.0.5',
      headers: {
        authorization: `Bearer ${sign({ sub: 'user-2', role: 'STUDENT', ver: 0 })}`,
      },
    });

    expect(a).toBe('user:user-1');
    expect(b).toBe('user:user-2');
  });

  it('gives the same bucket to a student and the chatbot acting for them', async () => {
    const token = sign({ sub: 'user-1', role: 'STUDENT', ver: 0 });
    const guard = build();

    const browser = await guard.tracker({
      ip: '203.0.113.7',
      headers: { authorization: `Bearer ${token}` },
    });
    const chatbot = await guard.tracker({
      ip: '172.18.0.9',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(browser).toBe(chatbot);
  });

  it('falls back to the IP without a token', async () => {
    const tracker = await build().tracker({ ip: '203.0.113.7', headers: {} });
    expect(tracker).toBe('ip:203.0.113.7');
  });

  it('ignores a token signed with another secret (no forged buckets)', async () => {
    const forged = sign(
      { sub: 'victim', role: 'STUDENT', ver: 0 },
      'attacker-secret-16-chars',
    );
    const tracker = await build().tracker({
      ip: '203.0.113.7',
      headers: { authorization: `Bearer ${forged}` },
    });
    expect(tracker).toBe('ip:203.0.113.7');
  });

  it('ignores an expired token', async () => {
    const expired = new JwtService({ secret: SECRET }).sign(
      { sub: 'user-1', role: 'STUDENT', ver: 0 },
      { expiresIn: -10 },
    );
    const tracker = await build().tracker({
      ip: '203.0.113.7',
      headers: { authorization: `Bearer ${expired}` },
    });
    expect(tracker).toBe('ip:203.0.113.7');
  });

  it('ignores a malformed authorization header', async () => {
    const tracker = await build().tracker({
      ip: '203.0.113.7',
      headers: { authorization: 'Basic abc' },
    });
    expect(tracker).toBe('ip:203.0.113.7');
  });
});
