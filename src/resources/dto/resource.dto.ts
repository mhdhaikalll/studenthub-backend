import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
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

export const RESOURCE_SORTS = ['relevance', 'recent', 'popular'] as const;
export type ResourceSort = (typeof RESOURCE_SORTS)[number];

// Multipart fields arrive as strings, so tags may be a JSON array or a CSV list.
function parseTags({ value }: { value: unknown }): unknown {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return value;
  }
  const text = value.trim();
  if (!text) {
    return [];
  }
  if (text.startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      return value;
    }
  }
  return text.split(',').map((tag) => tag.trim());
}

export class UploadResourceDto {
  @ApiProperty({
    example: 'CSC584 Lecture 1 Notes',
    minLength: 3,
    maxLength: 200,
  })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({
    example: 'Summarised notes for the first lecture.',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'CSC584', maxLength: 20 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @ApiProperty({ example: 'Lecture notes', minLength: 1, maxLength: 60 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['database', 'sql'],
    description:
      'Multipart only: send a JSON array or a comma-separated list. Stored as up to 5 ordered canonical slugs.',
  })
  @IsOptional()
  @Transform(parseTags)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class UpdateResourceDto {
  @ApiPropertyOptional({
    example: 'CSC584 Lecture 1 Notes',
    minLength: 3,
    maxLength: 200,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'CSC584', maxLength: 20 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @ApiPropertyOptional({
    example: 'Lecture notes',
    minLength: 1,
    maxLength: 60,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['database', 'sql'],
    description: 'Sending `[]` clears the tags.',
  })
  @IsOptional()
  @Transform(parseTags)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class ListResourcesDto {
  @ApiPropertyOptional({
    example: 'database',
    description: 'Case-insensitive search over title and description.',
    maxLength: 200,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ example: 'Lecture notes', maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({ example: 'CSC584', maxLength: 20 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @ApiPropertyOptional({
    example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b',
    description: 'Filter by uploader user ID.',
    maxLength: 64,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  uploader?: string;

  @ApiPropertyOptional({
    example: 'pdf',
    description: 'One of `pdf`, `docx`, `pptx`, `csv`.',
    maxLength: 20,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  fileType?: string;

  @ApiPropertyOptional({ example: 'database', maxLength: 40 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @ApiPropertyOptional({
    enum: RESOURCE_SORTS,
    default: 'relevance',
    description:
      '`relevance` is the default for authenticated callers; anonymous callers default to `recent`.',
  })
  @IsOptional()
  @IsIn(RESOURCE_SORTS)
  sort?: ResourceSort;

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
