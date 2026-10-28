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
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @IsOptional()
  @Transform(parseTags)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class UpdateResourceDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category?: string;

  @IsOptional()
  @Transform(parseTags)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class ListResourcesDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  category?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  uploader?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  fileType?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @IsOptional()
  @IsIn(RESOURCE_SORTS)
  sort?: ResourceSort;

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
