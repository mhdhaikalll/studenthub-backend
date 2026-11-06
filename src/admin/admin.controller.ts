import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ApiForbiddenError,
  ApiUnauthorizedError,
} from '../common/swagger/api-responses';
import {
  SystemHealthDto,
  SystemMetricsDto,
} from '../common/swagger/system-response.dto';
import { DiscussionsService } from '../discussions/discussions.service';
import { AdminService } from './admin.service';
import {
  ListDiscussionsDto,
  ListMentorsDto,
  ListUsersDto,
  ListWorkspacesDto,
  ModerateDto,
  ModerateMentorDto,
  ModerateWorkspaceDto,
  UpdateUserDto,
} from './dto/admin.dto';

// The global RolesGuard covers this, but an explicit guard keeps admin routes safe
// even if the APP_GUARD registration changes.
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
@Roles(Role.ADMIN)
@UseGuards(RolesGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly discussions: DiscussionsService,
  ) {}

  @Get('system-health')
  @ApiOperation({
    summary: 'Probe the database, Redis and object storage',
    description:
      'Each dependency is probed with a 2s timeout. Status is "degraded" only when the database fails; Redis and storage failures appear in checks without failing the whole endpoint.',
  })
  @ApiResponse({ status: 200, type: SystemHealthDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  health() {
    return this.admin.health();
  }

  @Get('system-metrics')
  @ApiOperation({
    summary: 'Read process metrics and mentoring queue depth',
    description:
      'Event loop lag, CPU since the previous call, and BullMQ job counts. Queue is null when REDIS_URL is unset, because no queue is registered then.',
  })
  @ApiResponse({ status: 200, type: SystemMetricsDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  metrics() {
    return this.admin.metrics();
  }

  @Get('users')
  users(@Query() query: ListUsersDto) {
    return this.admin.users(query);
  }

  @Patch('users/:userId')
  updateUser(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.admin.updateUser(userId, user.id, dto);
  }

  @Get('discussions')
  listDiscussions(@Query() query: ListDiscussionsDto) {
    return this.admin.discussions(query);
  }

  @Patch('discussions/:discussionId')
  moderateDiscussion(
    @Param('discussionId', ParseUUIDPipe) discussionId: string,
    @Body() dto: ModerateDto,
  ) {
    return this.discussions.moderate(discussionId, dto.isHidden);
  }

  @Get('discussions/:discussionId/comments')
  comments(@Param('discussionId', ParseUUIDPipe) discussionId: string) {
    return this.admin.comments(discussionId);
  }

  @Patch('discussions/:discussionId/comments/:commentId')
  moderateComment(
    @Param('discussionId', ParseUUIDPipe) discussionId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body() dto: ModerateDto,
  ) {
    return this.discussions.moderateComment(
      discussionId,
      commentId,
      dto.isHidden,
    );
  }

  @Get('mentors')
  mentors(@Query() query: ListMentorsDto) {
    return this.admin.mentors(query);
  }

  @Patch('mentors')
  setMentorActive(@Body() dto: ModerateMentorDto) {
    return this.admin.setMentorActive(dto.userId, dto.isActive);
  }

  @Get('workspaces')
  workspaces(@Query() query: ListWorkspacesDto) {
    return this.admin.workspaces(query);
  }

  // The doc lists PATCH /admin/workspaces without a segment, so the id travels in the body.
  @Patch('workspaces')
  setWorkspaceLocked(@Body() dto: ModerateWorkspaceDto) {
    return this.admin.setWorkspaceLocked(dto.id, dto.isLocked);
  }
}
