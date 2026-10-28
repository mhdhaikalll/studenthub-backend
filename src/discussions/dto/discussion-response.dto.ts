import { ApiProperty } from '@nestjs/swagger';
import { RankedPaginationMetaDto } from '../../common/swagger/pagination.dto';

export class DiscussionAuthorDto {
  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  id!: string;

  @ApiProperty({ example: 'Ali bin Ahmad' })
  fullName!: string;

  @ApiProperty({ example: null, nullable: true })
  avatarUrl!: string | null;
}

export class DiscussionDto {
  @ApiProperty({ example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' })
  id!: string;

  @ApiProperty({ example: 'How do I structure a NestJS monorepo?' })
  title!: string;

  @ApiProperty({
    example:
      'I am splitting a NestJS app into shared libs and wonder where DTOs belong.',
    description:
      'List endpoints return a 300 character excerpt; the detail endpoint returns the full body.',
  })
  content!: string;

  @ApiProperty({ example: 'Coursework' })
  category!: string;

  @ApiProperty({ example: 'CSC584', nullable: true })
  courseCode!: string | null;

  @ApiProperty({ type: [String], example: ['nest', 'architecture'] })
  tags!: string[];

  @ApiProperty({ example: 4, description: 'Sum of vote values.' })
  score!: number;

  @ApiProperty({ example: 2, description: 'Visible comments only.' })
  commentCount!: number;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  authorId!: string;

  @ApiProperty({ type: DiscussionAuthorDto })
  author!: DiscussionAuthorDto;

  @ApiProperty({
    enum: [1, 0, -1],
    example: 1,
    description: 'The viewer`s own vote. `0` for anonymous callers.',
  })
  viewerVote!: number;

  @ApiProperty({ example: true })
  viewerHasVoted!: boolean;

  @ApiProperty({
    example: 0.87,
    required: false,
    description:
      'Present only when the page was ordered by the personalization scorer.',
  })
  matchScore?: number;
}

export class DiscussionListDto {
  @ApiProperty({ type: [DiscussionDto] })
  data!: DiscussionDto[];

  @ApiProperty({ type: RankedPaginationMetaDto })
  meta!: RankedPaginationMetaDto;
}

export class DiscussionCommentAuthorDto {
  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  id!: string;

  @ApiProperty({ example: 'Siti binti Omar' })
  fullName!: string;

  @ApiProperty({ example: null, nullable: true })
  avatarUrl!: string | null;
}

export class DiscussionCommentDto {
  @ApiProperty({ example: '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d' })
  id!: string;

  @ApiProperty({ example: 'Put shared DTOs in a `libs/common` package.' })
  content!: string;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  authorId!: string;

  @ApiProperty({ type: DiscussionCommentAuthorDto })
  author!: DiscussionCommentAuthorDto;
}

export class DiscussionVoteResultDto {
  @ApiProperty({ example: 5, description: 'Recomputed vote sum.' })
  score!: number;

  @ApiProperty({
    enum: [1, 0, -1],
    example: 1,
    description: '`0` when the request removed the existing vote.',
  })
  viewerVote!: number;
}
