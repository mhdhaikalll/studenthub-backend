import {
  Body,
  Controller,
  Delete,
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
  SystemInfoDto,
  SystemInfraDto,
  SystemMetricsDto,
} from '../common/swagger/system-response.dto';
import { DiscussionsService } from '../discussions/discussions.service';
import { ResourcesService } from '../resources/resources.service';
import { AdminService } from './admin.service';
import {
  DeleteUserDto,
  ListDiscussionsDto,
  ListMentorsDto,
  ListResourcesAdminDto,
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
    private readonly resources: ResourcesService,
  ) {}

  @Get('system-health')
  @ApiOperation({
    summary: 'Probe the database, Redis, storage, assistant and mail relay',
    description:
      'Each dependency is probed with its own timeout and graded up, slow, down or not-configured by latency. level is "outage" when the database is down, "degraded" when any other dependency is down or anything is slow, else "operational". status (ok or degraded, database only) and checks are kept for older clients.',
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

  @Get('system-infra')
  @ApiOperation({
    summary: 'Read host, container and API traffic signals from Prometheus',
    description:
      'Host CPU, memory, load and disk (node-exporter), per-service container state (cAdvisor), API request rate, error ratio and latency (the backend metrics port), scrape target health and threshold alerts. Cached for 10s. available=false with a reason when PROMETHEUS_URL is unset or unreachable; each section is also independently available or not.',
  })
  @ApiResponse({ status: 200, type: SystemInfraDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  infra() {
    return this.admin.infra();
  }

  @Get('system-info')
  @ApiOperation({
    summary: 'Read the running build, migration state and backup freshness',
    description:
      'Build metadata baked into the image, the latest applied Prisma migration with any failed or pending ones, and the last backup run as reported by the backup container.',
  })
  @ApiResponse({ status: 200, type: SystemInfoDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  info() {
    return this.admin.info();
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

  @Delete('users/:userId')
  @ApiOperation({
    summary: 'Delete a user (soft by default, or hard)',
    description:
      'mode=soft (default) anonymises and locks the account but keeps its content. mode=hard removes the user and cascades to everything they own. Admins cannot be deleted directly; demote them first. You cannot delete yourself.',
  })
  deleteUser(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: DeleteUserDto,
  ) {
    return this.admin.deleteUser(userId, user.id, query.mode);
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

  @Get('resources')
  @ApiOperation({
    summary: 'List every resource, hidden ones included',
    description:
      'Newest first. Each row carries `pendingReports`, the number of open reports against it.',
  })
  listResources(@Query() query: ListResourcesAdminDto) {
    return this.admin.resources(query);
  }

  @Patch('resources/:resourceId')
  @ApiOperation({
    summary: 'Hide or restore a resource',
    description:
      'A hidden resource leaves the library, search and downloads; its row and file are kept.',
  })
  moderateResource(
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @Body() dto: ModerateDto,
  ) {
    return this.resources.moderate(resourceId, dto.isHidden);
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
