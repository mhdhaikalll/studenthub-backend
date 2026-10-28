import {
  Body,
  Controller,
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
import { MentoringRequestService } from './mentoring-request.service';
import { MentoringSafetyService } from './mentoring-safety.service';
import { MentoringBadgeService } from './mentoring-badge.service';
import {
  CreateRequestDto,
  DecideRequestDto,
  ListRequestsDto,
} from './dto/request.dto';
import { CreateReportDto } from './dto/safety.dto';

@Controller('mentoring')
export class MentoringRequestController {
  constructor(
    private readonly requests: MentoringRequestService,
    private readonly safety: MentoringSafetyService,
    private readonly badges: MentoringBadgeService,
  ) {}

  @Post('requests')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequestDto) {
    return this.requests.create(user.id, dto);
  }

  @Get('requests')
  list(@CurrentUser() user: AuthUser, @Query() query: ListRequestsDto) {
    return this.requests.list(user.id, query);
  }

  // Must precede :id so 'stats' is not parsed as a UUID.
  @Get('requests/stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.requests.stats(user.id);
  }

  @Get('requests/:id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.requests.detail(id, user.id);
  }

  @Patch('requests/:id')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideRequestDto,
  ) {
    return this.requests.decide(id, user.id, dto);
  }

  @Post('reports')
  report(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.safety.report(user.id, dto);
  }

  @Get('reports')
  myReports(@CurrentUser() user: AuthUser) {
    return this.safety.myReports(user.id);
  }

  @Post('blocks/:userId')
  @HttpCode(204)
  async block(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.safety.block(user.id, userId);
  }

  @Patch('blocks/:userId')
  @HttpCode(204)
  async unblock(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.safety.unblock(user.id, userId);
  }

  @Get('blocks')
  blocks(@CurrentUser() user: AuthUser) {
    return this.safety.blocks(user.id);
  }

  @Get('badges')
  myBadges(@CurrentUser() user: AuthUser) {
    return this.badges.mine(user.id);
  }

  @Get('badges/catalogue')
  catalogue() {
    return this.badges.catalogue();
  }
}
