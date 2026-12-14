import { Body, Controller, Delete, HttpCode, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import {
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { SubscribePushDto, UnsubscribePushDto } from './dto/push.dto';
import { PushService } from './push.service';

@ApiTags('Push')
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Post('subscribe')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Register this device for Web Push',
    description:
      'Upserts on `endpoint`, so re-registering the same browser is idempotent and a device that switches account moves to the new user.',
  })
  @ApiResponse({ status: 204, description: 'Subscription stored.' })
  @ApiUnauthorizedError()
  @ApiValidationError()
  async subscribe(
    @CurrentUser() user: AuthUser,
    @Body() dto: SubscribePushDto,
  ) {
    await this.push.subscribe(user.id, dto);
  }

  @Delete('subscribe')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Unregister this device',
    description:
      'Scoped to the caller: an unknown or foreign endpoint is a no-op.',
  })
  @ApiResponse({ status: 204, description: 'Subscription removed.' })
  @ApiUnauthorizedError()
  @ApiValidationError()
  async unsubscribe(
    @CurrentUser() user: AuthUser,
    @Body() dto: UnsubscribePushDto,
  ) {
    await this.push.unsubscribe(user.id, dto.endpoint);
  }
}
