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

export const DISCUSSION_SORTS = [
  'relevance',
  'recent',
  'top',
  'discussed',
] as const;
export type DiscussionSort = (typeof DISCUSSION_SORTS)[number];

export class CreateDiscussionDto {
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title!: string;

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  content!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

// Sending '' clears courseCode; omitting leaves it unchanged.
export class UpdateDiscussionDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  content?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class CreateCommentDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  content!: string;
}

export class UpdateCommentDto {
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  content!: string;
}

export class VoteDto {
  @IsIn([1, -1])
  value!: 1 | -1;
}

export class ListDiscussionsDto {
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
  author?: string;

  // Normalized with the write path, so '#WebDev' and 'webdev' both filter on webdev.
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @IsOptional()
  @IsIn(DISCUSSION_SORTS)
  sort?: DiscussionSort;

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
