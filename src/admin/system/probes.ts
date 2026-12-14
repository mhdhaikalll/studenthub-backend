import { connect } from 'net';

export type ProbeTier = 'critical' | 'important';
export type ProbeStatus = 'up' | 'slow' | 'down' | 'not-configured';
export type SystemLevel = 'operational' | 'degraded' | 'outage';

/** What a probe function settles to before it is graded against its thresholds. */
export interface ProbeOutcome {
  /** "up", "not-configured", or an error name. Never an error message. */
  result: string;
  latencyMs: number | null;
  detail: string | null;
}

export interface Probe {
  key: string;
  label: string;
  role: string;
  tier: ProbeTier;
  status: ProbeStatus;
  /** The error name when down, or the chatbot's failing sub-checks. */
  detail: string | null;
  latencyMs: number | null;
  slowAfterMs: number;
  timeoutMs: number;
  /** A fact about how the dependency is set up that changes how "up" reads. */
  note: string | null;
}

export interface ProbeSpec {
  key: string;
  label: string;
  role: string;
  tier: ProbeTier;
  slowAfterMs: number;
  timeoutMs: number;
}

/** Thrown by a probe to report a named failure with a safe, short detail. */
export class ProbeFailure extends Error {
  constructor(
    name: string,
    readonly detail: string | null = null,
  ) {
    super(name);
    this.name = name;
  }
}

export const NOT_CONFIGURED: ProbeOutcome = {
  result: 'not-configured',
  latencyMs: null,
  detail: null,
};

// Errors are reduced to a name: a driver message can carry the connection string.
// A probe that never settles would make the endpoint hang, so each one is bounded.
export async function timed(
  probe: () => Promise<unknown>,
  timeoutMs: number,
): Promise<ProbeOutcome> {
  let timer: NodeJS.Timeout | undefined;
  const started = performance.now();
  try {
    await Promise.race([
      probe(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const timeout = new Error(`probe exceeded ${timeoutMs}ms`);
          timeout.name = 'TimeoutError';
          reject(timeout);
        }, timeoutMs);
      }),
    ]);
    return { result: 'up', latencyMs: elapsed(started), detail: null };
  } catch (error) {
    const name = (error as { name?: string }).name ?? 'down';
    return {
      result: name,
      latencyMs: name === 'TimeoutError' ? null : elapsed(started),
      detail: error instanceof ProbeFailure ? error.detail : null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function elapsed(started: number): number {
  return Math.round((performance.now() - started) * 10) / 10;
}

export function grade(spec: ProbeSpec, outcome: ProbeOutcome): Probe {
  let status: ProbeStatus;
  if (outcome.result === 'not-configured') status = 'not-configured';
  else if (outcome.result !== 'up') status = 'down';
  else if ((outcome.latencyMs ?? 0) > spec.slowAfterMs) status = 'slow';
  else status = 'up';
  return {
    ...spec,
    status,
    detail: status === 'down' ? (outcome.detail ?? outcome.result) : null,
    latencyMs: outcome.latencyMs,
    note: null,
  };
}

/**
 * Outage: a critical dependency is down, so nothing that reads or writes campus
 * data works. Degraded: something users rely on is down or slow, or a critical
 * dependency is slow. Not-configured is a deployment choice, never a fault.
 */
export function systemLevel(probes: Probe[]): SystemLevel {
  if (probes.some((p) => p.tier === 'critical' && p.status === 'down')) {
    return 'outage';
  }
  if (probes.some((p) => p.status === 'down' || p.status === 'slow')) {
    return 'degraded';
  }
  return 'operational';
}

/**
 * The chatbot's /readyz answers 503 with the names of its failing sub-checks
 * (redis, vectors, embeddings...). Only those names are kept.
 */
export async function chatReadiness(
  url: string,
  timeoutMs: number,
): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (response.ok) return;
  let failing: string[] = [];
  try {
    const body = (await response.json()) as { checks?: Record<string, string> };
    failing = Object.entries(body.checks ?? {})
      .filter(([, v]) => !['ok', 'not_configured', 'disabled'].includes(v))
      .map(([k]) => k.replace(/[^a-z_]/gi, ''))
      .slice(0, 6);
  } catch {
    // Not JSON: the status code alone is the signal.
  }
  throw new ProbeFailure(
    response.status === 503 ? 'NotReady' : `HTTP${response.status}`,
    failing.length ? failing.join(', ') : null,
  );
}

/** Host and port of SMTP_URL without its credentials, or null when unset or invalid. */
export function smtpTarget(
  raw: string | undefined,
): { host: string; port: number } | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const secure = url.protocol === 'smtps:';
    const port = url.port ? Number(url.port) : secure ? 465 : 587;
    return url.hostname ? { host: url.hostname, port } : null;
  } catch {
    return null;
  }
}

/**
 * Mailpit captures mail without delivering it. "Up" then means the capture
 * works, not that students receive anything, so the probe says so.
 */
export function mailNote(
  target: { host: string; port: number } | null,
): string | null {
  if (!target) return null;
  const capture = target.host === 'mailpit' || target.port === 1025;
  return capture ? 'Mailpit: captured locally, not delivered' : null;
}

/**
 * Opens and closes a TCP connection: proves the relay accepts connections
 * without an SMTP conversation, so nothing is logged as a failed login.
 */
export function tcpReachable(
  host: string,
  port: number,
  timeoutMs: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new ProbeFailure('TimeoutError'));
    });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      socket.destroy();
      reject(new ProbeFailure(error.code ?? 'ConnectError'));
    });
  });
}
