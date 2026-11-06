import { ApiProperty } from '@nestjs/swagger';

export class PaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42, description: 'Total matching rows.' })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class RankedPaginationMetaDto extends PaginationMetaDto {
  @ApiProperty({
    example: true,
    description:
      'True when the page was ordered by the personalization scorer.',
  })
  personalized!: boolean;

  @ApiProperty({
    example: 300,
    description: 'Number of rows scored in memory for this page.',
  })
  candidateWindow!: number;

  @ApiProperty({
    example: false,
    description:
      'True when more rows match the filters than the scorer saw, so the window is a ranked subset rather than a complete ordering. `total` is still the exact match count.',
  })
  truncated!: boolean;
}
