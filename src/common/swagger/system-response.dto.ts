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

export class SystemHealthDto {
  @ApiProperty({
    example: 'ok',
    enum: ['ok', 'degraded'],
    description:
      'Degraded only when the database probe fails; Redis and storage are reported but do not fail the overall status.',
  })
  status!: string;

  @ApiProperty({ type: HealthChecksDto })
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
