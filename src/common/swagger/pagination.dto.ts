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
    description:
      'Number of rows scored in memory. On a personalized sort, `total` is this window size, not the table count.',
  })
  candidateWindow!: number;
}
