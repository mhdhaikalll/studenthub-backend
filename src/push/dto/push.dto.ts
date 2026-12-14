import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

// Mirrors `PushSubscription.toJSON()` from the browser, with `keys` flattened
// so the client posts a flat body (the API forbids non-whitelisted fields).
export class SubscribePushDto {
  @ApiProperty({
    description: 'Push service endpoint from `subscription.endpoint`.',
    example: 'https://fcm.googleapis.com/fcm/send/abcd1234',
  })
  @IsUrl({ require_tld: false, protocols: ['https'] })
  @MaxLength(2048)
  endpoint!: string;

  @ApiProperty({
    description: '`subscription.getKey("p256dh")`, base64url encoded.',
  })
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  p256dh!: string;

  @ApiProperty({
    description: '`subscription.getKey("auth")`, base64url encoded.',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(256)
  auth!: string;

  @ApiPropertyOptional({
    description: 'Client user-agent, recorded for debugging.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;
}

export class UnsubscribePushDto {
  @ApiProperty({
    description: 'Endpoint to remove. Scoped to the caller.',
    example: 'https://fcm.googleapis.com/fcm/send/abcd1234',
  })
  @IsUrl({ require_tld: false, protocols: ['https'] })
  @MaxLength(2048)
  endpoint!: string;
}
