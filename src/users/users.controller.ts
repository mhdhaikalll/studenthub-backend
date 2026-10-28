import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import {
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { MeDto, PublicProfileDto } from './dto/user-response.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Get the authenticated profile',
    description:
      'Includes private fields such as `email`, `role` and `points`.',
  })
  @ApiResponse({ status: 200, type: MeDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Patch('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Update the authenticated profile',
    description:
      'Omit `interest` to leave interests untouched; send `[]` to clear them.',
  })
  @ApiResponse({ status: 200, type: MeDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  @ApiValidationError()
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.users.updateMe(user.id, dto);
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Get a public student profile',
    description:
      'Never exposes `email`, `role`, `points` or verification state.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: PublicProfileDto })
  @ApiNotFoundError()
  publicProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.publicProfile(id);
  }
}
