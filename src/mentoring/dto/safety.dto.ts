import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const REPORT_REASONS = [
  'HARASSMENT',
  'NO_SHOW',
  'INAPPROPRIATE_CONTENT',
  'ABUSE',
  'SPAM',
  'OTHER',
] as const;

export class CreateReportDto {
  @IsString()
  @MinLength(1)
  workspaceId!: string;

  @IsIn(REPORT_REASONS)
  reason!: (typeof REPORT_REASONS)[number];

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  details!: string;

  @IsOptional()
  @IsString()
  sessionId?: string;
}
