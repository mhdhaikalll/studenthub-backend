import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ErrorResponseDto {
  @ApiProperty({ example: 400, description: 'HTTP status code.' })
  statusCode!: number;

  @ApiProperty({
    example: 'Invalid or expired token',
    description:
      'Human readable error. Validation failures return one message per invalid field.',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  message!: string | string[];

  @ApiPropertyOptional({
    example: 'Bad Request',
    description: 'HTTP status text.',
  })
  error?: string;
}

export class PaymentRequiredResponseDto {
  @ApiProperty({ example: 'Insufficient points' })
  message!: string;

  @ApiProperty({ example: 1, description: 'Points required for the action.' })
  required!: number;

  @ApiProperty({
    example: 0,
    description: 'Caller balance at the time of failure.',
  })
  balance!: number;
}

export class DuplicateResourceResponseDto {
  @ApiProperty({ example: 'Duplicate resource detected (level 1)' })
  message!: string;

  @ApiProperty({ example: 1, description: 'Duplicate detection level (1-3).' })
  level!: number;

  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'Matching resources that triggered the duplicate verdict.',
  })
  duplicates!: Record<string, unknown>[];
}
