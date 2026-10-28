import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateSessionDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  topic?: string;

  @IsISO8601()
  scheduledAt!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  @IsIn(['ONLINE', 'IN_PERSON'])
  mode!: 'ONLINE' | 'IN_PERSON';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  location?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

// Content only: moving a session must go through /reschedule.
export class UpdateSessionDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  topic?: string;

  @IsOptional()
  @IsIn(['ONLINE', 'IN_PERSON'])
  mode?: 'ONLINE' | 'IN_PERSON';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  location?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class RespondSessionDto {
  @IsIn(['CONFIRM', 'DECLINE'])
  action!: 'CONFIRM' | 'DECLINE';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RescheduleSessionDto {
  @IsISO8601()
  scheduledAt!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CancelSessionDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class ListSessionsDto {
  @IsOptional()
  @IsIn(['upcoming', 'past', 'pending', 'all'])
  scope?: 'upcoming' | 'past' | 'pending' | 'all';
}

export class ReviewDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
