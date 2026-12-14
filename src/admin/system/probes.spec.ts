import { createServer, Server } from 'net';
import {
  chatReadiness,
  grade,
  Probe,
  ProbeSpec,
  mailNote,
  smtpTarget,
  systemLevel,
  tcpReachable,
  timed,
} from './probes';

const SPEC: ProbeSpec = {
  key: 'database',
  label: 'Database',
  role: 'Primary datastore',
  tier: 'critical',
  slowAfterMs: 100,
  timeoutMs: 2_000,
};

function probe(overrides: Partial<Probe>): Probe {
  return {
    ...SPEC,
    status: 'up',
    detail: null,
    latencyMs: 1,
    note: null,
    ...overrides,
  };
}

describe('grade', () => {
  it('grades by latency', () => {
    expect(
      grade(SPEC, { result: 'up', latencyMs: 20, detail: null }).status,
    ).toBe('up');
    expect(
      grade(SPEC, { result: 'up', latencyMs: 150, detail: null }).status,
    ).toBe('slow');
  });

  it('keeps the error name as detail when down', () => {
    const graded = grade(SPEC, {
      result: 'TimeoutError',
      latencyMs: null,
      detail: null,
    });
    expect(graded).toMatchObject({ status: 'down', detail: 'TimeoutError' });
  });

  it('treats not-configured as neutral', () => {
    const graded = grade(SPEC, {
      result: 'not-configured',
      latencyMs: null,
      detail: null,
    });
    expect(graded.status).toBe('not-configured');
  });
});

describe('systemLevel', () => {
  it('is an outage only when a critical probe is down', () => {
    expect(systemLevel([probe({ status: 'down' })])).toBe('outage');
    expect(systemLevel([probe({ tier: 'important', status: 'down' })])).toBe(
      'degraded',
    );
  });

  it('is degraded when anything is slow', () => {
    expect(systemLevel([probe({ status: 'slow' })])).toBe('degraded');
  });

  it('ignores not-configured', () => {
    expect(
      systemLevel([
        probe({}),
        probe({ tier: 'important', status: 'not-configured' }),
      ]),
    ).toBe('operational');
  });
});

describe('timed', () => {
  it('measures latency and never returns the error message', async () => {
    const outcome = await timed(
      () => Promise.reject(new Error('postgresql://u:secret@h/db')),
      1_000,
    );
    expect(outcome.result).toBe('Error');
    expect(JSON.stringify(outcome)).not.toContain('secret');
  });
});

describe('smtpTarget', () => {
  it('drops credentials and defaults the port', () => {
    expect(smtpTarget('smtp://user:pass@mail.example.com')).toEqual({
      host: 'mail.example.com',
      port: 587,
    });
    expect(smtpTarget('smtps://mail.example.com')).toEqual({
      host: 'mail.example.com',
      port: 465,
    });
    expect(smtpTarget('smtp://mailpit:1025')).toEqual({
      host: 'mailpit',
      port: 1025,
    });
  });

  it('is null when unset or invalid', () => {
    expect(smtpTarget(undefined)).toBeNull();
    expect(smtpTarget('not a url')).toBeNull();
  });
});

describe('tcpReachable', () => {
  let server: Server;
  let port: number;

  beforeAll(async () => {
    server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    port = (server.address() as { port: number }).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('resolves when the port accepts a connection', async () => {
    await expect(
      tcpReachable('127.0.0.1', port, 1_000),
    ).resolves.toBeUndefined();
  });

  it('rejects with the socket error code when refused', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, '127.0.0.1', resolve),
    );
    const freePort = (closed.address() as { port: number }).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    await expect(
      tcpReachable('127.0.0.1', freePort, 1_000),
    ).rejects.toMatchObject({
      name: 'ECONNREFUSED',
    });
  });
});

describe('chatReadiness', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('passes when the chatbot is ready', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(
      chatReadiness('http://chat/readyz', 1_000),
    ).resolves.toBeUndefined();
  });

  it('names the failing sub-checks on 503', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'degraded',
          checks: {
            redis: 'ok',
            vectors: 'error',
            embeddings: 'error',
            lexical: 'disabled',
          },
        }),
        { status: 503 },
      ),
    );
    const outcome = await timed(
      () => chatReadiness('http://chat/readyz', 1_000),
      1_000,
    );
    expect(outcome).toMatchObject({
      result: 'NotReady',
      detail: 'vectors, embeddings',
    });
  });
});

describe('mailNote', () => {
  it('says when mail is only captured by Mailpit', () => {
    expect(mailNote({ host: 'mailpit', port: 1025 })).toMatch(/not delivered/);
    expect(mailNote({ host: 'smtp.gmail.com', port: 587 })).toBeNull();
    expect(mailNote(null)).toBeNull();
  });
});
