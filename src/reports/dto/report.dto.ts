import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ReportReason, ReportStatus, ReportTargetType } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateReportDto {
  @ApiProperty({ enum: ReportTargetType })
  @IsIn(Object.values(ReportTargetType))
  targetType!: ReportTargetType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetId!: string;

  // Secondary reference for targets that have one (a mentoring session).
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  contextId?: string;

  @ApiProperty({ enum: ReportReason })
  @IsIn(Object.values(ReportReason))
  reason!: ReportReason;

  @ApiProperty({ minLength: 10, maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  details!: string;
}

export class ListReportsDto {
  @ApiPropertyOptional({ enum: ReportStatus })
  @IsOptional()
  @IsIn(Object.values(ReportStatus))
  status?: ReportStatus;

  @ApiPropertyOptional({ enum: ReportTargetType })
  @IsOptional()
  @IsIn(Object.values(ReportTargetType))
  targetType?: ReportTargetType;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class DecideReportDto {
  @ApiProperty({ enum: ['REVIEWED', 'DISMISSED', 'ACTIONED'] })
  @IsIn(['REVIEWED', 'DISMISSED', 'ACTIONED'])
  status!: 'REVIEWED' | 'DISMISSED' | 'ACTIONED';

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  adminNote?: string;

  // Only meaningful with ACTIONED: the account is locked for this many days.
  @ApiPropertyOptional({ minimum: 1, maximum: 3650 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  suspendDays?: number;

  // Only with ACTIONED on a DISCUSSION or RESOURCE: delete the content instead
  // of hiding it. Irreversible; a resource's stored file is removed too.
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  deleteContent?: boolean;
}
