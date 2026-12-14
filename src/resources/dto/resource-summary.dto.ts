import { ApiProperty } from '@nestjs/swagger';

/**
 * What the resource summary endpoint returns.
 *
 * The excerpt is deliberately bounded: it is enough to summarise a document,
 * not enough to reproduce it. The full text stays behind the paid download and
 * `fileUrl`/`fileKey` are never part of this shape.
 */
export class ResourceSummaryDto {
  @ApiProperty({ example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' })
  id!: string;

  @ApiProperty({ example: 'CSC584 Lecture 1 Notes' })
  title!: string;

  @ApiProperty({
    example: 'The process of organising data to reduce redundancy...',
    description:
      'Extracted text, truncated to at most 4000 characters. Empty when the file had no extractable text.',
  })
  excerpt!: string;

  @ApiProperty({
    example: true,
    description:
      'True when the stored text is longer than `excerpt`, so the excerpt is only the first part of the document.',
  })
  truncated!: boolean;
}
