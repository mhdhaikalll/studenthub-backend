import { Injectable, Logger } from '@nestjs/common';
import {
  PrometheusClient,
  PrometheusUnavailableError,
  PromSample,
} from './prometheus.client';

/** Several admins polling the same page share one round of queries. */
const CACHE_MS = 10_000;

// Long-running services in compose.yml. One-shot jobs (backend-migrate,
// backend-seed, chat-ingest) exit by design, so they are never "missing".
const DEFAULT_SERVICES =
  'proxy,frontend,backend,chat-api,companion,postgres,vectors,redis,mailpit,backup,' +
  'prometheus,grafana,node-exporter,cadvisor,postgres-exporter,redis-exporter';
// Profile-gated: absent is a deployment choice, not a fault.
const DEFAULT_OPTIONAL = 'watch,cloudflared';

const DISK_WARN = 0.85;
const DISK_CRIT = 0.95;
const MEMORY_WARN = 0.9;
const ERROR_RATIO_WARN = 0.05;
const P95_WARN_SECONDS = 1;
const FLAPPING_RESTARTS_1H = 3;

export type AlertSeverity = 'warning' | 'critical';

export interface InfraAlert {
  severity: AlertSeverity;
  source: 'host' | 'containers' | 'traffic' | 'targets';
  message: string;
}

export interface DiskUsage {
  mountpoint: string;
  sizeBytes: number;
  availableBytes: number;
  usedRatio: number;
}

export interface HostSnapshot {
  cpuPercent: number | null;
  cores: number | null;
  load1: number | null;
  load5: number | null;
  load15: number | null;
  memoryTotalBytes: number | null;
  memoryAvailableBytes: number | null;
  memoryUsedRatio: number | null;
  uptimeSeconds: number | null;
  disks: DiskUsage[];
}

export type ContainerState = 'running' | 'restarting' | 'missing';

export interface ContainerSnapshot {
  service: string;
  state: ContainerState;
  optional: boolean;
  uptimeSeconds: number | null;
  cpuPercent: number | null;
  memoryBytes: number | null;
  memoryLimitBytes: number | null;
  restarts1h: number;
  restarts24h: number;
}

export interface RouteStat {
  method: string;
  route: string;
  value: number;
}

export interface TrafficSnapshot {
  windowMinutes: number;
  requestsPerSecond: number | null;
  errorRatio: number | null;
  p95Seconds: number | null;
  throttledPerMinute: number | null;
  /** 5xx responses in the last hour, worst routes first. */
  topErrorRoutes: RouteStat[];
  /** p95 seconds over 15 minutes, slowest routes first. */
  slowestRoutes: RouteStat[];
}

export interface ScrapeTarget {
  job: string;
  instance: string;
  up: boolean;
}

type Section<T> =
  { available: true; data: T } | { available: false; reason: string };

export interface SystemInfra {
  available: boolean;
  reason: string | null;
  sampledAt: string;
  host: Section<HostSnapshot>;
  containers: Section<ContainerSnapshot[]>;
  traffic: Section<TrafficSnapshot>;
  targets: ScrapeTarget[];
  alerts: InfraAlert[];
}

function list(raw: string | undefined, fallback: string): string[] {
  return (raw?.trim() || fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function round(value: number | null, digits = 1): number | null {
  if (value === null) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function bytes(value: number | null): string {
  if (value === null) return '?';
  const gb = value / 1024 ** 3;
  return gb >= 1
    ? `${gb.toFixed(1)} GB`
    : `${Math.round(value / 1024 ** 2)} MB`;
}

@Injectable()
export class SystemInfraService {
  private readonly logger = new Logger(SystemInfraService.name);
  private cache: { at: number; value: Promise<SystemInfra> } | null = null;

  constructor(private readonly prom: PrometheusClient) {}

  private get project(): string {
    return process.env.COMPOSE_PROJECT?.trim() || 'studenthub';
  }

  snapshot(): Promise<SystemInfra> {
    const now = Date.now();
    if (this.cache && now - this.cache.at < CACHE_MS) return this.cache.value;
    const value = this.collect().catch((error: unknown) => {
      this.cache = null;
      throw error;
    });
    this.cache = { at: now, value };
    return value;
  }

  private async collect(): Promise<SystemInfra> {
    const sampledAt = new Date().toISOString();
    let targets: ScrapeTarget[];
    try {
      targets = (await this.prom.query('up')).map((row) => ({
        job: row.labels.job ?? '',
        instance: row.labels.instance ?? '',
        up: row.value === 1,
      }));
    } catch (error) {
      const reason =
        error instanceof PrometheusUnavailableError
          ? error.reason
          : 'query-failed';
      const off = { available: false as const, reason };
      return {
        available: false,
        reason,
        sampledAt,
        host: off,
        containers: off,
        traffic: off,
        targets: [],
        alerts: [],
      };
    }

    const jobUp = (job: string) => targets.some((t) => t.job === job && t.up);
    const [host, containers, traffic] = await Promise.all([
      this.section(jobUp('node'), 'node-exporter is not scraped', () =>
        this.host(),
      ),
      this.section(jobUp('cadvisor'), 'cAdvisor is not scraped', () =>
        this.containers(),
      ),
      this.section(
        jobUp('backend'),
        'the backend metrics port is not scraped',
        () => this.traffic(),
      ),
    ]);

    return {
      available: true,
      reason: null,
      sampledAt,
      host,
      containers,
      traffic,
      targets: targets.sort((a, b) => a.job.localeCompare(b.job)),
      alerts: alerts(host, containers, traffic, targets),
    };
  }

  private async section<T>(
    scraped: boolean,
    missing: string,
    read: () => Promise<T | null>,
  ): Promise<Section<T>> {
    if (!scraped) return { available: false, reason: missing };
    try {
      const data = await read();
      return data === null
        ? { available: false, reason: 'no data yet' }
        : { available: true, data };
    } catch (error) {
      this.logger.warn(`infra query failed: ${(error as Error).name}`);
      return { available: false, reason: 'query failed' };
    }
  }

  private async host(): Promise<HostSnapshot> {
    const mounts = list(process.env.HOST_DISK_MOUNTPOINTS, '/');
    const fs = `mountpoint=~"${mounts.map(escapeRegex).join('|')}",fstype!~"tmpfs|ramfs|overlay|squashfs"`;
    const [cpu, cores, l1, l5, l15, total, avail, uptime, size, free] =
      await Promise.all([
        this.prom.scalar(
          '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[2m])))',
        ),
        this.prom.scalar(
          'count(count by (cpu) (node_cpu_seconds_total{mode="idle"}))',
        ),
        this.prom.scalar('max(node_load1)'),
        this.prom.scalar('max(node_load5)'),
        this.prom.scalar('max(node_load15)'),
        this.prom.scalar('max(node_memory_MemTotal_bytes)'),
        this.prom.scalar('max(node_memory_MemAvailable_bytes)'),
        this.prom.scalar('max(node_time_seconds - node_boot_time_seconds)'),
        this.prom.byLabel(
          `max by (mountpoint) (node_filesystem_size_bytes{${fs}})`,
          'mountpoint',
        ),
        this.prom.byLabel(
          `max by (mountpoint) (node_filesystem_avail_bytes{${fs}})`,
          'mountpoint',
        ),
      ]);

    const disks: DiskUsage[] = [];
    for (const [mountpoint, sizeBytes] of size) {
      const availableBytes = free.get(mountpoint) ?? null;
      if (!sizeBytes || availableBytes === null) continue;
      disks.push({
        mountpoint,
        sizeBytes,
        availableBytes,
        usedRatio: round(1 - availableBytes / sizeBytes, 3)!,
      });
    }
    disks.sort((a, b) => b.usedRatio - a.usedRatio);

    return {
      cpuPercent: round(cpu),
      cores,
      load1: round(l1, 2),
      load5: round(l5, 2),
      load15: round(l15, 2),
      memoryTotalBytes: total,
      memoryAvailableBytes: avail,
      memoryUsedRatio:
        total && avail !== null ? round(1 - avail / total, 3) : null,
      uptimeSeconds: uptime === null ? null : Math.round(uptime),
      disks,
    };
  }

  private async containers(): Promise<ContainerSnapshot[] | null> {
    const label = 'container_label_com_docker_compose_service';
    const sel = `container_label_com_docker_compose_project="${escapeLabel(this.project)}",${label}!=""`;
    const by = (q: string) => this.prom.byLabel(q, label);
    const [started, cpu, mem, limit, r1h, r24h] = await Promise.all([
      by(`max by (${label}) (container_start_time_seconds{${sel}})`),
      by(
        `sum by (${label}) (rate(container_cpu_usage_seconds_total{${sel}}[2m])) * 100`,
      ),
      by(`sum by (${label}) (container_memory_working_set_bytes{${sel}})`),
      by(`max by (${label}) (container_spec_memory_limit_bytes{${sel}})`),
      by(
        `sum by (${label}) (changes(container_start_time_seconds{${sel}}[1h]))`,
      ),
      by(
        `sum by (${label}) (changes(container_start_time_seconds{${sel}}[24h]))`,
      ),
    ]);
    // cAdvisor without Docker labels (seen on some Docker Desktop setups) would
    // otherwise report every service as missing.
    if (started.size === 0) return null;

    const now = Date.now() / 1000;
    const expected = list(process.env.MONITOR_SERVICES, DEFAULT_SERVICES);
    const optional = new Set(
      list(process.env.MONITOR_OPTIONAL_SERVICES, DEFAULT_OPTIONAL),
    );
    const names = new Set([...expected, ...optional, ...started.keys()]);

    const rows: ContainerSnapshot[] = [];
    for (const service of names) {
      const start = started.get(service) ?? null;
      const restarts1h = Math.round(r1h.get(service) ?? 0);
      const memLimit = limit.get(service) ?? null;
      const present = start !== null;
      rows.push({
        service,
        state: !present
          ? 'missing'
          : restarts1h >= FLAPPING_RESTARTS_1H
            ? 'restarting'
            : 'running',
        optional: optional.has(service),
        uptimeSeconds: present ? Math.max(0, Math.round(now - start)) : null,
        cpuPercent: present ? round(cpu.get(service) ?? null) : null,
        memoryBytes: present ? (mem.get(service) ?? null) : null,
        // cAdvisor reports "no limit" as 0 or as a huge sentinel near 2^63.
        memoryLimitBytes: memLimit && memLimit < 2 ** 50 ? memLimit : null,
        restarts1h,
        restarts24h: Math.round(r24h.get(service) ?? 0),
      });
    }
    const rank: Record<ContainerState, number> = {
      missing: 0,
      restarting: 1,
      running: 2,
    };
    return rows.sort(
      (a, b) =>
        Number(a.optional) - Number(b.optional) ||
        rank[a.state] - rank[b.state] ||
        a.service.localeCompare(b.service),
    );
  }

  private async traffic(): Promise<TrafficSnapshot> {
    const job = 'job="backend"';
    const [rps, errors, p95, throttled, topErrors, slowest] = await Promise.all(
      [
        this.prom.scalar(`sum(rate(http_requests_total{${job}}[5m]))`),
        this.prom.scalar(
          `sum(rate(http_requests_total{${job},status=~"5.."}[5m])) / sum(rate(http_requests_total{${job}}[5m]))`,
        ),
        this.prom.scalar(
          `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${job}}[5m])))`,
        ),
        this.prom.scalar(
          `sum(rate(http_requests_total{${job},status="429"}[5m])) * 60`,
        ),
        this.prom.query(
          `topk(5, sum by (method, route) (increase(http_requests_total{${job},status=~"5.."}[1h])) > 0)`,
        ),
        this.prom.query(
          `topk(5, histogram_quantile(0.95, sum by (le, method, route) (rate(http_request_duration_seconds_bucket{${job},route!="unmatched"}[15m]))))`,
        ),
      ],
    );
    return {
      windowMinutes: 5,
      requestsPerSecond: round(rps, 2),
      // No traffic makes the ratio 0/0; with nothing served nothing failed.
      errorRatio: rps === 0 ? 0 : round(errors, 4),
      p95Seconds: round(p95, 3),
      throttledPerMinute: round(throttled, 1),
      topErrorRoutes: routeStats(topErrors, 0),
      slowestRoutes: routeStats(slowest, 3),
    };
  }
}

function routeStats(rows: PromSample[], digits: number): RouteStat[] {
  return rows
    .filter((r) => r.value !== null)
    .map((r) => ({
      method: r.labels.method ?? '',
      route: r.labels.route ?? '',
      value: round(r.value, digits)!,
    }))
    .sort((a, b) => b.value - a.value);
}

// A PromQL string literal holding a regex: each regex escape needs its own backslash
// escaped. Mountpoints are operator config, and a quote would end the literal.
function escapeRegex(value: string): string {
  return value.replace(/"/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');
}

function escapeLabel(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

export function alerts(
  host: Section<HostSnapshot>,
  containers: Section<ContainerSnapshot[]>,
  traffic: Section<TrafficSnapshot>,
  targets: ScrapeTarget[],
): InfraAlert[] {
  const out: InfraAlert[] = [];

  if (host.available) {
    for (const disk of host.data.disks) {
      if (disk.usedRatio >= DISK_WARN) {
        out.push({
          severity: disk.usedRatio >= DISK_CRIT ? 'critical' : 'warning',
          source: 'host',
          message: `Disk ${disk.mountpoint} is ${Math.round(disk.usedRatio * 100)}% full (${bytes(disk.availableBytes)} free).`,
        });
      }
    }
    const mem = host.data.memoryUsedRatio;
    if (mem !== null && mem >= MEMORY_WARN) {
      out.push({
        severity: 'warning',
        source: 'host',
        message: `Host memory is ${Math.round(mem * 100)}% used (${bytes(host.data.memoryAvailableBytes)} available).`,
      });
    }
  }

  if (containers.available) {
    for (const c of containers.data) {
      if (c.state === 'missing' && !c.optional) {
        out.push({
          severity: 'critical',
          source: 'containers',
          message: `${c.service} is not running.`,
        });
      } else if (c.state === 'restarting') {
        out.push({
          severity: 'critical',
          source: 'containers',
          message: `${c.service} restarted ${c.restarts1h} times in the last hour.`,
        });
      }
    }
  }

  if (traffic.available) {
    const t = traffic.data;
    if (t.errorRatio !== null && t.errorRatio >= ERROR_RATIO_WARN) {
      out.push({
        severity: 'critical',
        source: 'traffic',
        message: `${(t.errorRatio * 100).toFixed(1)}% of API requests failed with a server error in the last ${t.windowMinutes} minutes.`,
      });
    }
    if (t.p95Seconds !== null && t.p95Seconds >= P95_WARN_SECONDS) {
      out.push({
        severity: 'warning',
        source: 'traffic',
        message: `API p95 response time is ${t.p95Seconds.toFixed(2)} s.`,
      });
    }
  }

  for (const target of targets) {
    if (!target.up) {
      out.push({
        severity: 'warning',
        source: 'targets',
        message: `Prometheus cannot scrape ${target.job} (${target.instance}).`,
      });
    }
  }

  const order: Record<AlertSeverity, number> = { critical: 0, warning: 1 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
