import {
  PrometheusClient,
  PrometheusUnavailableError,
  PromSample,
} from './prometheus.client';
import { SystemInfraService } from './system-infra.service';

const SVC = 'container_label_com_docker_compose_service';

type Answer = (promql: string) => PromSample[];

function client(answer: Answer, configured = true): PrometheusClient {
  const c = new PrometheusClient();
  c.query = jest.fn((q: string) => {
    if (!configured)
      return Promise.reject(new PrometheusUnavailableError('not-configured'));
    return Promise.resolve(answer(q));
  });
  return c;
}

const one = (value: number | null): PromSample[] => [{ labels: {}, value }];
const per = (rows: Record<string, number>): PromSample[] =>
  Object.entries(rows).map(([service, value]) => ({
    labels: { [SVC]: service },
    value,
  }));

const targets: PromSample[] = ['node', 'cadvisor', 'backend', 'postgres'].map(
  (job) => ({
    labels: { job, instance: `${job}:1` },
    value: job === 'postgres' ? 0 : 1,
  }),
);

function healthyAnswer(q: string): PromSample[] {
  if (q === 'up') return targets;
  if (q.includes('node_filesystem_size_bytes'))
    return [{ labels: { mountpoint: '/' }, value: 100 }];
  if (q.includes('node_filesystem_avail_bytes'))
    return [{ labels: { mountpoint: '/' }, value: 8 }];
  if (q.includes('MemTotal')) return one(1000);
  if (q.includes('MemAvailable')) return one(400);
  if (q.includes('node_cpu_seconds_total') && q.startsWith('100'))
    return one(12.34);
  if (q.includes('count by (cpu)')) return one(4);
  if (
    q.includes('container_start_time_seconds') &&
    q.includes('changes') &&
    q.includes('[1h]')
  )
    return per({ backend: 0, 'chat-api': 4 });
  if (q.includes('container_start_time_seconds') && q.includes('changes'))
    return per({ backend: 1, 'chat-api': 6 });
  if (q.includes('container_start_time_seconds'))
    return per({
      backend: Date.now() / 1000 - 3600,
      'chat-api': Date.now() / 1000 - 60,
    });
  if (q.includes('container_spec_memory_limit_bytes'))
    return per({ backend: 2 ** 62, 'chat-api': 512e6 });
  if (q.includes('container_memory_working_set_bytes'))
    return per({ backend: 180e6, 'chat-api': 290e6 });
  if (q.includes('container_cpu_usage_seconds_total'))
    return per({ backend: 2.5, 'chat-api': 9 });
  if (q.includes('status=~"5.."') && q.startsWith('sum(rate')) return one(0.1);
  if (q.includes('topk') && q.includes('5..'))
    return [{ labels: { method: 'POST', route: '/discussions' }, value: 7 }];
  if (q.includes('topk'))
    return [
      { labels: { method: 'GET', route: '/admin/users' }, value: 0.4321 },
    ];
  if (q.includes('histogram_quantile')) return one(0.084);
  if (q.includes('status="429"')) return one(0);
  if (q.includes('http_requests_total')) return one(3.21);
  return one(null);
}

describe('SystemInfraService', () => {
  beforeEach(() => {
    process.env.MONITOR_SERVICES = 'backend,chat-api,postgres';
    process.env.MONITOR_OPTIONAL_SERVICES = 'watch';
  });

  afterEach(() => {
    delete process.env.MONITOR_SERVICES;
    delete process.env.MONITOR_OPTIONAL_SERVICES;
  });

  it('reports unavailable when Prometheus is not configured', async () => {
    const service = new SystemInfraService(client(healthyAnswer, false));
    await expect(service.snapshot()).resolves.toMatchObject({
      available: false,
      reason: 'not-configured',
      host: { available: false },
    });
  });

  it('builds host, container and traffic snapshots with alerts', async () => {
    const service = new SystemInfraService(client(healthyAnswer));
    const infra = await service.snapshot();

    expect(infra.available).toBe(true);
    expect(infra.host).toMatchObject({
      available: true,
      data: {
        cpuPercent: 12.3,
        cores: 4,
        memoryUsedRatio: 0.6,
        disks: [{ mountpoint: '/', usedRatio: 0.92 }],
      },
    });

    if (!infra.containers.available) throw new Error('containers unavailable');
    const byName = Object.fromEntries(
      infra.containers.data.map((c) => [c.service, c]),
    );
    expect(byName.postgres).toMatchObject({
      state: 'missing',
      optional: false,
    });
    expect(byName['chat-api']).toMatchObject({
      state: 'restarting',
      restarts1h: 4,
      memoryLimitBytes: 512e6,
    });
    expect(byName.backend).toMatchObject({
      state: 'running',
      memoryLimitBytes: null,
    });
    expect(byName.watch).toMatchObject({ state: 'missing', optional: true });

    expect(infra.traffic).toMatchObject({
      available: true,
      data: {
        requestsPerSecond: 3.21,
        p95Seconds: 0.084,
        topErrorRoutes: [{ route: '/discussions', value: 7 }],
        slowestRoutes: [{ route: '/admin/users', value: 0.432 }],
      },
    });

    const messages = infra.alerts.map((a) => `${a.severity}:${a.message}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        'critical:postgres is not running.',
        'critical:chat-api restarted 4 times in the last hour.',
        expect.stringMatching(/^warning:Disk \/ is 92% full/),
        'warning:Prometheus cannot scrape postgres (postgres:1).',
      ]),
    );
    expect(messages.some((m) => m.includes('watch'))).toBe(false);
    expect(infra.alerts[0].severity).toBe('critical');
  });

  it('marks a section unavailable when its exporter is not scraped', async () => {
    const service = new SystemInfraService(
      client((q) =>
        q === 'up'
          ? targets.filter((t) => t.labels.job !== 'node')
          : healthyAnswer(q),
      ),
    );
    const infra = await service.snapshot();
    expect(infra.host).toEqual({
      available: false,
      reason: 'node-exporter is not scraped',
    });
  });

  it('caches a snapshot for concurrent admins', async () => {
    const c = client(healthyAnswer);
    const service = new SystemInfraService(c);
    await Promise.all([service.snapshot(), service.snapshot()]);
    const upCalls = (c.query as jest.Mock).mock.calls.filter(
      ([q]) => q === 'up',
    );
    expect(upCalls).toHaveLength(1);
  });
});
