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

export const DISCUSSION_SORTS = [
  'relevance',
  'recent',
  'top',
  'discussed',
] as const;
export type DiscussionSort = (typeof DISCUSSION_SORTS)[number];

export class CreateDiscussionDto {
  @ApiProperty({
    example: 'How do I structure a NestJS monorepo?',
    minLength: 5,
    maxLength: 200,
  })
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title!: string;

  @ApiProperty({
    example:
      'I am splitting a NestJS app into shared libs and wonder where DTOs belong.',
    minLength: 10,
    maxLength: 20000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  content!: string;

  @ApiProperty({ example: 'Coursework', minLength: 1, maxLength: 60 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @ApiPropertyOptional({ example: 'CSC584', maxLength: 20 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['nest', 'architecture'],
    description:
      'Up to 5 ordered canonical slugs. Normalized on write (`#WebDev` -> `webdev`); the first tag carries the most weight.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

// Sending '' clears courseCode; omitting leaves it unchanged.
export class UpdateDiscussionDto {
  @ApiPropertyOptional({
    example: 'How do I structure a NestJS monorepo?',
    minLength: 5,
    maxLength: 200,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ minLength: 10, maxLength: 20000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  content?: string;

  @ApiPropertyOptional({ example: 'Coursework', minLength: 1, maxLength: 60 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional({
    example: 'CSC584',
    maxLength: 20,
    description: 'Sending an empty string clears the stored course code.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['nest', 'architecture'],
    description: 'Sending `[]` clears the tags.',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class CreateCommentDto {
  @ApiProperty({
    example: 'Put shared DTOs in a `libs/common` package.',
    minLength: 2,
    maxLength: 5000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  content!: string;
}

export class UpdateCommentDto {
  @ApiProperty({
    example: 'Edited: put shared DTOs in `libs/common`.',
    minLength: 2,
    maxLength: 5000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  content!: string;
}

export class VoteDto {
  @ApiProperty({
    enum: [1, -1],
    example: 1,
    description:
      '`1` upvotes, `-1` downvotes. Sending the value already stored removes the vote (toggle).',
  })
  @IsIn([1, -1])
  value!: 1 | -1;
}

export class ListDiscussionsDto {
  @ApiPropertyOptional({
    example: 'monorepo',
    description: 'Case-insensitive search over title and content.',
    maxLength: 200,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ example: 'Coursework', maxLength: 60 })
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
    description: 'Filter by author user ID.',
    maxLength: 64,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  author?: string;

  @ApiPropertyOptional({
    example: 'web-dev',
    description:
      'Single canonical tag slug. Normalized the same way as writes, so `#WebDev` and `webdev` are equivalent.',
    maxLength: 40,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @ApiPropertyOptional({
    enum: DISCUSSION_SORTS,
    default: 'relevance',
    description:
      '`relevance` is the default for authenticated callers and scores a bounded candidate window. Anonymous callers default to `recent`.',
  })
  @IsOptional()
  @IsIn(DISCUSSION_SORTS)
  sort?: DiscussionSort;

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
