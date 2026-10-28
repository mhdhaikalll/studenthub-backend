import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { MentoringProfileService } from './mentoring-profile.service';
import {
  AvailabilityQueryDto,
  CreateProfileDto,
  DiscoverMentorsDto,
  RecommendMentorsDto,
  UpdateProfileDto,
} from './dto/profile.dto';

@Controller()
export class MentoringProfileController {
  constructor(private readonly profiles: MentoringProfileService) {}

  @Post('mentoring/profile')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProfileDto) {
    return this.profiles.create(user.id, dto);
  }

  @Get('mentoring/profile')
  mine(@CurrentUser() user: AuthUser) {
    return this.profiles.mine(user.id);
  }

  @Patch('mentoring/profile')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.profiles.update(user.id, dto);
  }

  @Delete('mentoring/profile')
  deactivate(@CurrentUser() user: AuthUser) {
    return this.profiles.deactivate(user.id);
  }

  @Get('mentoring/profile/slots')
  slots(@CurrentUser() user: AuthUser) {
    return this.profiles.slots(user.id);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('mentors')
  discover(@Query() query: DiscoverMentorsDto, @CurrentUser() user?: AuthUser) {
    return this.profiles.discover(query, user?.id);
  }

  @Get('mentors/recommended')
  recommended(
    @CurrentUser() user: AuthUser,
    @Query() query: RecommendMentorsDto,
  ) {
    return this.profiles.recommended(
      user.id,
      query.limit,
      query.courseCode,
      query.topic,
    );
  }

  // Auth is required here because the response exposes a schedule.
  @Get('mentors/:userId/availability')
  availability(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: AvailabilityQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    void user;
    return this.profiles.availability(userId, query.from, query.to);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('mentors/:userId')
  detail(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.profiles.detail(userId, user?.id);
  }
}
