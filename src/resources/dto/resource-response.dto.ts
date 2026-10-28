import { ApiProperty } from '@nestjs/swagger';
import { RankedPaginationMetaDto } from '../../common/swagger/pagination.dto';

export class ResourceUploaderDto {
  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  id!: string;

  @ApiProperty({ example: 'Ali bin Ahmad' })
  fullName!: string;

  @ApiProperty({ example: null, nullable: true })
  avatarUrl!: string | null;
}

export class ResourceCountsDto {
  @ApiProperty({ example: 4 })
  bookmarks!: number;

  @ApiProperty({ example: 12 })
  downloads!: number;
}

export class ResourceDto {
  @ApiProperty({ example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' })
  id!: string;

  @ApiProperty({ example: 'CSC584 Lecture 1 Notes' })
  title!: string;

  @ApiProperty({ example: null, nullable: true })
  description!: string | null;

  @ApiProperty({ example: 'lecture-1.pdf' })
  fileName!: string;

  @ApiProperty({
    example: 'pdf',
    description: 'One of `pdf`, `docx`, `pptx`, `csv`.',
  })
  fileType!: string;

  @ApiProperty({ example: 204800, description: 'Size in bytes.' })
  fileSize!: number;

  @ApiProperty({ example: 'CSC584', nullable: true })
  courseCode!: string | null;

  @ApiProperty({ example: 'Lecture notes' })
  category!: string;

  @ApiProperty({ type: [String], example: ['database', 'sql'] })
  tags!: string[];

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  updatedAt!: string;

  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  uploaderId!: string;

  @ApiProperty({ type: ResourceUploaderDto })
  uploader!: ResourceUploaderDto;

  @ApiProperty({ type: ResourceCountsDto })
  _count!: ResourceCountsDto;

  @ApiProperty({ example: 1, description: 'Point cost for a first download.' })
  downloadCost!: number;

  @ApiProperty({
    example: false,
    description:
      'True for ADMINs, the uploader, and users who already paid. Always false for anonymous callers.',
  })
  viewerHasAccess!: boolean;

  @ApiProperty({ example: false })
  viewerHasBookmarked!: boolean;

  @ApiProperty({
    example: 0.72,
    required: false,
    description:
      'Present only when the page was ordered by the personalization scorer.',
  })
  matchScore?: number;
}

export class ResourceListDto {
  @ApiProperty({ type: [ResourceDto] })
  data!: ResourceDto[];

  @ApiProperty({ type: RankedPaginationMetaDto })
  meta!: RankedPaginationMetaDto;
}
