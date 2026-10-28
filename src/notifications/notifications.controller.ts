import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { toBool } from '../common/transforms';
import {
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { NotificationListDto } from './dto/notification-response.dto';
import { NotificationsService } from './notifications.service';

export class ListNotificationsDto {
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

  @ApiProperty({
    example: false,
    required: false,
    default: false,
    description: 'Query string `true` / `false`. Only unread rows when true.',
  })
  // Query strings arrive as 'true' / 'false', so convert before validating.
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  unreadOnly?: boolean;
}

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'List your notifications',
    description:
      'Newest first, paginated. Real-time delivery uses the `/notifications` Socket.IO namespace and the `notification:new` event.',
  })
  @ApiResponse({ status: 200, type: NotificationListDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  list(@CurrentUser() user: AuthUser, @Query() query: ListNotificationsDto) {
    return this.notifications.list(
      user.id,
      query.page,
      query.limit,
      query.unreadOnly,
    );
  }

  @Patch('read-all')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark every notification as read' })
  @ApiResponse({
    status: 204,
    description: 'All unread notifications marked read.',
  })
  @ApiUnauthorizedError()
  async markAllRead(@CurrentUser() user: AuthUser) {
    await this.notifications.markAllRead(user.id);
  }

  @Patch(':id/read')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Mark one notification as read',
    description:
      'Scoped to the caller: another user`s notification returns 404 rather than 403 so existence is not leaked.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Notification marked read.' })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  async markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.notifications.markRead(user.id, id);
  }
}
