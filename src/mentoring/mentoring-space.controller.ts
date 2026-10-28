import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { MentoringSpaceService } from './mentoring-space.service';
import { MentoringSessionService } from './mentoring-session.service';
import {
  CreateGoalDto,
  EndProgramDto,
  ListSpacesDto,
  ShareResourceDto,
  UpdateGoalDto,
} from './dto/space.dto';
import {
  CancelSessionDto,
  CreateSessionDto,
  ListSessionsDto,
  RescheduleSessionDto,
  RespondSessionDto,
  ReviewDto,
  UpdateSessionDto,
} from './dto/session.dto';

@Controller('mentoring/spaces')
export class MentoringSpaceController {
  constructor(
    private readonly spaces: MentoringSpaceService,
    private readonly sessions: MentoringSessionService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListSpacesDto) {
    return this.spaces.list(user.id, query.status);
  }

  @Get(':id')
  overview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.spaces.overview(id, user.id);
  }

  @Get(':id/summary')
  summary(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.spaces.summary(id, user.id);
  }

  @Post(':id/end')
  end(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EndProgramDto,
  ) {
    return this.spaces.end(id, user.id, dto.reason);
  }

  // ---- Goals ----

  @Get(':id/goals')
  goals(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.spaces.goals(id, user.id);
  }

  @Post(':id/goals')
  addGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateGoalDto,
  ) {
    return this.spaces.addGoal(id, user.id, dto);
  }

  @Patch(':id/goals/:goalId')
  updateGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.spaces.updateGoal(id, user.id, goalId, dto);
  }

  @Delete(':id/goals/:goalId')
  @HttpCode(204)
  async removeGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('goalId', ParseUUIDPipe) goalId: string,
  ) {
    await this.spaces.removeGoal(id, user.id, goalId);
  }

  // ---- Shared resources ----

  @Get(':id/resources')
  resources(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.spaces.overview(id, user.id).then((space) => space.resources);
  }

  @Post(':id/resources')
  addResource(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareResourceDto,
  ) {
    return this.spaces.addResource(id, user.id, dto.resourceId);
  }

  @Delete(':id/resources/:resourceId')
  removeResource(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
  ) {
    return this.spaces.removeResource(id, user.id, resourceId);
  }

  // ---- Reviews ----

  @Get(':id/reviews')
  reviews(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.spaces.reviews(id, user.id);
  }

  @Post(':id/reviews')
  reviewProgram(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
  ) {
    return this.spaces.reviewProgram(id, user.id, dto);
  }

  @Post(':id/sessions/:sessionId/review')
  reviewSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: ReviewDto,
  ) {
    return this.spaces.reviewSession(id, sessionId, user.id, dto);
  }

  // ---- Sessions ----

  @Get(':id/sessions')
  listSessions(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListSessionsDto,
  ) {
    return this.sessions.list(id, user.id, query.scope);
  }

  @Post(':id/sessions')
  createSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSessionDto,
  ) {
    return this.sessions.create(id, user.id, dto);
  }

  @Get(':id/sessions/:sessionId')
  sessionDetail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.sessions.detail(id, sessionId, user.id);
  }

  @Patch(':id/sessions/:sessionId')
  updateSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: UpdateSessionDto,
  ) {
    return this.sessions.update(id, sessionId, user.id, dto);
  }

  @Delete(':id/sessions/:sessionId')
  @HttpCode(204)
  async removeSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    await this.sessions.remove(id, sessionId, user.id);
  }

  @Post(':id/sessions/:sessionId/respond')
  respond(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: RespondSessionDto,
  ) {
    return this.sessions.respond(id, sessionId, user.id, dto);
  }

  @Post(':id/sessions/:sessionId/reschedule')
  reschedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: RescheduleSessionDto,
  ) {
    return this.sessions.reschedule(id, sessionId, user.id, dto);
  }

  @Post(':id/sessions/:sessionId/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: CancelSessionDto,
  ) {
    return this.sessions.cancel(id, sessionId, user.id, dto);
  }

  @Post(':id/sessions/:sessionId/complete')
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.sessions.complete(id, sessionId, user.id);
  }
}
