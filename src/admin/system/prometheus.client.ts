import { Injectable } from '@nestjs/common';

const QUERY_TIMEOUT_MS = 2_500;

export interface PromSample {
  labels: Record<string, string>;
  value: number | null;
}

interface PromResponse {
  status: string;
  data?: {
    resultType: string;
    result: { metric: Record<string, string>; value: [number, string] }[];
  };
  errorType?: string;
}

export class PrometheusUnavailableError extends Error {
  constructor(
    readonly reason: 'not-configured' | 'unreachable' | 'query-failed',
  ) {
    super(reason);
    this.name = 'PrometheusUnavailableError';
  }
}

/**
 * Instant queries against the Prometheus HTTP API on the internal network.
 * Only fixed PromQL written in this codebase is sent; nothing user-supplied.
 */
@Injectable()
export class PrometheusClient {
  get baseUrl(): string | null {
    const url = process.env.PROMETHEUS_URL?.trim().replace(/\/+$/, '');
    return url ? url : null;
  }

  get configured(): boolean {
    return this.baseUrl !== null;
  }

  async query(promql: string): Promise<PromSample[]> {
    const base = this.baseUrl;
    if (!base) throw new PrometheusUnavailableError('not-configured');

    let response: Response;
    try {
      response = await fetch(`${base}/api/v1/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ query: promql }),
        signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
      });
    } catch {
      throw new PrometheusUnavailableError('unreachable');
    }
    if (!response.ok) throw new PrometheusUnavailableError('query-failed');

    const body = (await response.json()) as PromResponse;
    if (body.status !== 'success' || body.data?.resultType !== 'vector') {
      throw new PrometheusUnavailableError('query-failed');
    }
    return body.data.result.map((row) => ({
      labels: row.metric,
      value: finite(Number(row.value[1])),
    }));
  }

  /** The first sample's value, or null when the query matched nothing. */
  async scalar(promql: string): Promise<number | null> {
    const rows = await this.query(promql);
    return rows[0]?.value ?? null;
  }

  /** Values keyed by one label, for "sum by (label)" style queries. */
  async byLabel(
    promql: string,
    label: string,
  ): Promise<Map<string, number | null>> {
    const rows = await this.query(promql);
    return new Map(rows.map((row) => [row.labels[label] ?? '', row.value]));
  }
}

// Prometheus answers NaN for 0/0 (no traffic) and +Inf for an empty histogram.
function finite(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}
