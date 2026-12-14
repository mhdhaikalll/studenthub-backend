import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class HealthChecksDto {
  @ApiProperty({
    example: 'up',
    description:
      'Database probe result: "up" or the error name when it failed.',
  })
  database!: string;

  @ApiProperty({
    example: 'up',
    description:
      'Redis probe result: "up", "not-configured" when REDIS_URL is unset, or the error name.',
  })
  redis!: string;

  @ApiProperty({
    example: 'up',
    description:
      'Object storage probe result: "up" or the error name when it failed.',
  })
  storage!: string;
}

export class MemoryUsageDto {
  @ApiProperty({ example: 180, description: 'Resident set size in MB.' })
  rssMb!: number;

  @ApiProperty({ example: 74, description: 'V8 heap in use, in MB.' })
  heapUsedMb!: number;
}

export class ProbeDto {
  @ApiProperty({
    example: 'database',
    enum: ['database', 'redis', 'storage', 'chat', 'mail'],
  })
  key!: string;

  @ApiProperty({ example: 'Database' })
  label!: string;

  @ApiProperty({ example: 'Primary datastore' })
  role!: string;

  @ApiProperty({
    example: 'critical',
    enum: ['critical', 'important'],
    description:
      'A critical probe that is down makes the level "outage"; an important one makes it "degraded".',
  })
  tier!: string;

  @ApiProperty({
    example: 'up',
    enum: ['up', 'slow', 'down', 'not-configured'],
  })
  status!: string;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description:
      'When down: the error name, or the assistant\'s failing sub-checks (e.g. "vectors, embeddings"). Never an error message.',
  })
  detail!: string | null;

  @ApiPropertyOptional({
    example: 3.2,
    nullable: true,
    description:
      'Round-trip time of the probe. Null when not configured or timed out.',
  })
  latencyMs!: number | null;

  @ApiProperty({
    example: 250,
    description: 'Answers slower than this are graded "slow".',
  })
  slowAfterMs!: number;

  @ApiProperty({
    example: 2000,
    description: 'Answers slower than this are graded "down" (TimeoutError).',
  })
  timeoutMs!: number;

  @ApiPropertyOptional({
    example: 'Mailpit: captured locally, not delivered',
    nullable: true,
    description:
      'Set when the setup changes how "up" reads, e.g. mail going to Mailpit.',
  })
  note!: string | null;
}

export class SystemHealthDto {
  @ApiProperty({
    example: 'ok',
    enum: ['ok', 'degraded'],
    description:
      'Degraded only when the database probe fails; Redis and storage are reported but do not fail the overall status.',
  })
  status!: string;

  @ApiProperty({
    example: 'operational',
    enum: ['operational', 'degraded', 'outage'],
    description:
      'Outage: the database is down. Degraded: any other probe is down, or any probe is slow. Not-configured never counts.',
  })
  level!: string;

  @ApiProperty({ type: [ProbeDto] })
  probes!: ProbeDto[];

  @ApiProperty({
    type: HealthChecksDto,
    description: 'Legacy shape of the first three probes.',
  })
  checks!: HealthChecksDto;

  @ApiProperty({ example: 12345, description: 'Process uptime in seconds.' })
  uptimeSeconds!: number;

  @ApiProperty({ example: 'v22.11.0' })
  nodeVersion!: string;

  @ApiProperty({ type: MemoryUsageDto })
  memory!: MemoryUsageDto;

  @ApiProperty({ example: 'Asia/Kuala_Lumpur' })
  timezone!: string;
}

export class QueueCountsDto {
  @ApiPropertyOptional({ example: 0 })
  waiting?: number;

  @ApiPropertyOptional({ example: 1 })
  active?: number;

  @ApiPropertyOptional({ example: 0 })
  delayed?: number;

  @ApiPropertyOptional({ example: 0 })
  failed?: number;

  @ApiPropertyOptional({ example: 24 })
  completed?: number;
}

export class SystemMetricsDto {
  @ApiProperty({
    example: 1.2,
    description:
      'Milliseconds between scheduling an immediate callback and running it. Above ~100ms means the event loop is saturated.',
  })
  eventLoopLagMs!: number;

  @ApiProperty({
    example: 3.4,
    description: 'CPU percent since the previous call, across all cores.',
  })
  cpuPercent!: number;

  @ApiPropertyOptional({
    type: QueueCountsDto,
    nullable: true,
    description:
      'Mentoring queue depth, or null when BullMQ is not registered (no REDIS_URL). Failed jobs are the signal that the scheduler is broken.',
  })
  queue!: QueueCountsDto | null;
}

// ---------------------------------------------------------------- infra

export class DiskUsageDto {
  @ApiProperty({ example: '/' })
  mountpoint!: string;

  @ApiProperty({ example: 63350456320 })
  sizeBytes!: number;

  @ApiProperty({ example: 41234567168 })
  availableBytes!: number;

  @ApiProperty({ example: 0.349, description: '0..1' })
  usedRatio!: number;
}

export class HostSnapshotDto {
  @ApiPropertyOptional({
    example: 12.4,
    nullable: true,
    description: 'Whole-host CPU over 2 minutes.',
  })
  cpuPercent!: number | null;

  @ApiPropertyOptional({ example: 4, nullable: true })
  cores!: number | null;

  @ApiPropertyOptional({ example: 0.42, nullable: true })
  load1!: number | null;

  @ApiPropertyOptional({ example: 0.38, nullable: true })
  load5!: number | null;

  @ApiPropertyOptional({ example: 0.31, nullable: true })
  load15!: number | null;

  @ApiPropertyOptional({ example: 4124000256, nullable: true })
  memoryTotalBytes!: number | null;

  @ApiPropertyOptional({ example: 2050000000, nullable: true })
  memoryAvailableBytes!: number | null;

  @ApiPropertyOptional({ example: 0.503, nullable: true })
  memoryUsedRatio!: number | null;

  @ApiPropertyOptional({
    example: 864000,
    nullable: true,
    description: 'Host uptime, not process uptime.',
  })
  uptimeSeconds!: number | null;

  @ApiProperty({
    type: [DiskUsageDto],
    description: 'HOST_DISK_MOUNTPOINTS, fullest first.',
  })
  disks!: DiskUsageDto[];
}

export class ContainerSnapshotDto {
  @ApiProperty({ example: 'backend', description: 'Compose service name.' })
  service!: string;

  @ApiProperty({
    example: 'running',
    enum: ['running', 'restarting', 'missing'],
    description: 'restarting: 3 or more restarts in the last hour.',
  })
  state!: string;

  @ApiProperty({
    example: false,
    description: 'Profile-gated: missing is expected, not a fault.',
  })
  optional!: boolean;

  @ApiPropertyOptional({ example: 86400, nullable: true })
  uptimeSeconds!: number | null;

  @ApiPropertyOptional({
    example: 2.1,
    nullable: true,
    description: 'Percent of one core.',
  })
  cpuPercent!: number | null;

  @ApiPropertyOptional({ example: 187000000, nullable: true })
  memoryBytes!: number | null;

  @ApiPropertyOptional({
    example: 671088640,
    nullable: true,
    description: 'Null when no limit is set.',
  })
  memoryLimitBytes!: number | null;

  @ApiProperty({ example: 0 })
  restarts1h!: number;

  @ApiProperty({ example: 0 })
  restarts24h!: number;
}

export class RouteStatDto {
  @ApiProperty({ example: 'GET' })
  method!: string;

  @ApiProperty({ example: '/discussions/:discussionId' })
  route!: string;

  @ApiProperty({
    example: 0.412,
    description: 'Count (errors) or seconds (p95), per list.',
  })
  value!: number;
}

export class TrafficSnapshotDto {
  @ApiProperty({ example: 5 })
  windowMinutes!: number;

  @ApiPropertyOptional({ example: 3.21, nullable: true })
  requestsPerSecond!: number | null;

  @ApiPropertyOptional({
    example: 0.002,
    nullable: true,
    description: 'Share of 5xx responses, 0..1.',
  })
  errorRatio!: number | null;

  @ApiPropertyOptional({ example: 0.084, nullable: true })
  p95Seconds!: number | null;

  @ApiPropertyOptional({
    example: 0,
    nullable: true,
    description: 'Requests rejected by the rate limiter (429).',
  })
  throttledPerMinute!: number | null;

  @ApiProperty({
    type: [RouteStatDto],
    description: '5xx count in the last hour.',
  })
  topErrorRoutes!: RouteStatDto[];

  @ApiProperty({
    type: [RouteStatDto],
    description: 'p95 seconds over 15 minutes.',
  })
  slowestRoutes!: RouteStatDto[];
}

export class HostSectionDto {
  @ApiProperty({ example: true })
  available!: boolean;

  @ApiPropertyOptional({ example: 'node-exporter is not scraped' })
  reason?: string;

  @ApiPropertyOptional({ type: HostSnapshotDto })
  data?: HostSnapshotDto;
}

export class ContainersSectionDto {
  @ApiProperty({ example: true })
  available!: boolean;

  @ApiPropertyOptional({ example: 'cAdvisor is not scraped' })
  reason?: string;

  @ApiPropertyOptional({ type: [ContainerSnapshotDto] })
  data?: ContainerSnapshotDto[];
}

export class TrafficSectionDto {
  @ApiProperty({ example: true })
  available!: boolean;

  @ApiPropertyOptional({ example: 'the backend metrics port is not scraped' })
  reason?: string;

  @ApiPropertyOptional({ type: TrafficSnapshotDto })
  data?: TrafficSnapshotDto;
}

export class ScrapeTargetDto {
  @ApiProperty({ example: 'postgres' })
  job!: string;

  @ApiProperty({ example: 'postgres-exporter:9187' })
  instance!: string;

  @ApiProperty({ example: true })
  up!: boolean;
}

export class InfraAlertDto {
  @ApiProperty({ example: 'warning', enum: ['warning', 'critical'] })
  severity!: string;

  @ApiProperty({
    example: 'host',
    enum: ['host', 'containers', 'traffic', 'targets'],
  })
  source!: string;

  @ApiProperty({ example: 'Disk / is 87% full (8.1 GB free).' })
  message!: string;
}

export class SystemInfraDto {
  @ApiProperty({
    example: true,
    description: 'False when Prometheus is not configured or not reachable.',
  })
  available!: boolean;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    enum: ['not-configured', 'unreachable', 'query-failed'],
  })
  reason!: string | null;

  @ApiProperty({ example: '2026-12-14T08:00:00.000Z' })
  sampledAt!: string;

  @ApiProperty({ type: HostSectionDto })
  host!: HostSectionDto;

  @ApiProperty({ type: ContainersSectionDto })
  containers!: ContainersSectionDto;

  @ApiProperty({ type: TrafficSectionDto })
  traffic!: TrafficSectionDto;

  @ApiProperty({ type: [ScrapeTargetDto] })
  targets!: ScrapeTargetDto[];

  @ApiProperty({
    type: [InfraAlertDto],
    description: 'Threshold breaches, critical first.',
  })
  alerts!: InfraAlertDto[];
}

// ---------------------------------------------------------------- info

export class BuildInfoDto {
  @ApiProperty({ example: '0.0.1' })
  version!: string;

  @ApiProperty({
    example: '0305d13',
    description: '"unknown" when the image was built without GIT_SHA.',
  })
  gitSha!: string;

  @ApiPropertyOptional({ example: '2026-12-14T07:55:00Z', nullable: true })
  buildTime!: string | null;

  @ApiProperty({ example: 'local' })
  imageTag!: string;

  @ApiProperty({ example: 'v22.11.0' })
  nodeVersion!: string;

  @ApiProperty({
    example: '2026-12-14T07:58:12.000Z',
    description: 'When this process started.',
  })
  startedAt!: string;
}

export class MigrationStatusDto {
  @ApiProperty({ example: true })
  available!: boolean;

  @ApiPropertyOptional({
    example: '20261211120000_user_soft_delete',
    nullable: true,
  })
  latest!: string | null;

  @ApiPropertyOptional({ example: '2026-12-11T12:01:00.000Z', nullable: true })
  latestAppliedAt!: string | null;

  @ApiProperty({ example: 42 })
  applied!: number;

  @ApiProperty({
    type: [String],
    description:
      'Started but never finished: migrate deploy will refuse to run.',
  })
  failed!: string[];

  @ApiPropertyOptional({
    type: [String],
    nullable: true,
    description:
      'Shipped in the image but not applied. Null when the migrations folder is not shipped.',
  })
  pending!: string[] | null;
}

export class BackupStatusDto {
  @ApiProperty({
    example: true,
    description: 'False when BACKUP_STATUS_DIR is unset.',
  })
  configured!: boolean;

  @ApiPropertyOptional({ example: '2026-12-14T06:00:00.000Z', nullable: true })
  lastRunAt!: string | null;

  @ApiPropertyOptional({
    example: 'ok',
    enum: ['ok', 'failed'],
    nullable: true,
  })
  lastResult!: string | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'postgres, vectors, uploads or verify.',
  })
  failedStep!: string | null;

  @ApiPropertyOptional({ example: '2026-12-14T06:00:00.000Z', nullable: true })
  lastSuccessAt!: string | null;

  @ApiPropertyOptional({ example: 52428800, nullable: true })
  sizeBytes!: number | null;

  @ApiPropertyOptional({ example: 14, nullable: true })
  durationSeconds!: number | null;

  @ApiPropertyOptional({
    example: 2.1,
    nullable: true,
    description: 'Hours since the last success.',
  })
  ageHours!: number | null;

  @ApiProperty({ example: 13 })
  maxAgeHours!: number;

  @ApiProperty({
    example: false,
    description:
      'True when the last success is older than maxAgeHours, or there is none.',
  })
  stale!: boolean;
}

export class SystemInfoDto {
  @ApiProperty({ type: BuildInfoDto })
  build!: BuildInfoDto;

  @ApiProperty({ type: MigrationStatusDto })
  migrations!: MigrationStatusDto;

  @ApiProperty({ type: BackupStatusDto })
  backup!: BackupStatusDto;
}
