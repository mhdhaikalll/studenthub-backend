import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { ApiUnauthorizedError } from '../common/swagger/api-responses';
import { BadgesService } from './badges.service';

@ApiTags('Badges')
@ApiBearerAuth('bearer')
@Controller('badges')
export class BadgesController {
  constructor(private readonly badges: BadgesService) {}

  @Get()
  @ApiOperation({
    summary: 'Badges the caller holds, across every module',
    description:
      'Newest first. Content badges that no longer qualify (revoked) are omitted.',
  })
  @ApiResponse({ status: 200, description: 'Held badges.' })
  @ApiUnauthorizedError()
  mine(@CurrentUser() user: AuthUser) {
    return this.badges.mine(user.id);
  }

  @Get('catalogue')
  @ApiOperation({
    summary: 'Every badge that can be earned',
    description:
      'Includes `category`, the mentoring `audience` (null elsewhere) and `target`, the threshold for count-based badges (null otherwise).',
  })
  @ApiResponse({ status: 200, description: 'The catalogue, easiest first.' })
  @ApiUnauthorizedError()
  catalogue() {
    return this.badges.catalogue();
  }

  @Get('progress')
  @ApiOperation({
    summary: 'The caller’s progress toward each count-based badge',
    description:
      '`current` is the caller’s best count for the badge’s rule; `earned` is whether it is held now.',
  })
  @ApiResponse({ status: 200, description: 'One row per count-based badge.' })
  @ApiUnauthorizedError()
  progress(@CurrentUser() user: AuthUser) {
    return this.badges.progress(user.id);
  }
}
