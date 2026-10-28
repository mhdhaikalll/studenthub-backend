import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateRequestDto {
  @IsString()
  @MinLength(1)
  mentorId!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  message!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  topic?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;
}

export class DecideRequestDto {
  @IsIn(['ACCEPT', 'DECLINE', 'CANCEL', 'COMPLETE'])
  action!: 'ACCEPT' | 'DECLINE' | 'CANCEL' | 'COMPLETE';

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  suggestedMentorId?: string;
}

export class ListRequestsDto {
  @IsOptional()
  @IsIn(['all', 'mentor', 'mentee'])
  role?: 'all' | 'mentor' | 'mentee';

  @IsOptional()
  @IsIn([
    'PENDING',
    'ACCEPTED',
    'REJECTED',
    'CANCELLED',
    'COMPLETED',
    'EXPIRED',
  ])
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
