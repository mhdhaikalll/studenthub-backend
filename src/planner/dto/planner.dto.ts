import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TaskPriority, TaskStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { toBool } from '../../common/transforms';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const blankToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export const TASK_SORTS = ['dueDate', 'priority', 'createdAt'] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

export class CreateTaskDto {
  @ApiProperty({
    example: 'Finish CSC584 lab report',
    minLength: 1,
    maxLength: 200,
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({
    example: 'Include the ERD and the test plan.',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    example: '2026-11-13',
    description:
      'Deadline day in Asia/Kuala_Lumpur. Stored as that day`s midnight; omit for no deadline.',
  })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  dueDate?: string | null;

  @ApiPropertyOptional({ enum: TaskPriority, example: TaskPriority.HIGH })
  @IsOptional()
  @IsIn(Object.values(TaskPriority))
  priority?: TaskPriority;
}

export class UpdateTaskDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 200 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    example: '2026-11-13',
    nullable: true,
    description: 'Send `null` or `""` to clear the deadline.',
  })
  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  dueDate?: string | null;

  @ApiPropertyOptional({ enum: TaskPriority })
  @IsOptional()
  @IsIn(Object.values(TaskPriority))
  priority?: TaskPriority;

  @ApiPropertyOptional({
    enum: TaskStatus,
    description:
      'Forward only (TODO -> IN_PROGRESS -> COMPLETED) or reopen a completed task. Completion stamps `completedAt`; reopening clears it.',
  })
  @IsOptional()
  @IsIn(Object.values(TaskStatus))
  status?: TaskStatus;
}

export class ListTasksDto {
  @ApiPropertyOptional({ enum: TaskStatus, isArray: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((v) => v.trim()) : value,
  )
  @IsIn(Object.values(TaskStatus), { each: true })
  status?: TaskStatus[];

  @ApiPropertyOptional({ enum: TaskPriority })
  @IsOptional()
  @IsIn(Object.values(TaskPriority))
  priority?: TaskPriority;

  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'First deadline day to include, in Asia/Kuala_Lumpur.',
  })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({
    description: 'Only tasks whose deadline has passed and are not completed.',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  overdue?: boolean;

  @ApiPropertyOptional({ enum: TASK_SORTS, default: 'dueDate' })
  @IsOptional()
  @IsIn(TASK_SORTS)
  sort?: TaskSort;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AgendaQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-03',
    description:
      'First day. Defaults to 7 days before today (Asia/Kuala_Lumpur).',
  })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-05',
    description: 'Last day. Defaults to 30 days after today. Maximum 62 days.',
  })
  @IsOptional()
  @IsString()
  to?: string;
}
