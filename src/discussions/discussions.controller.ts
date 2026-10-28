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
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { DiscussionsService } from './discussions.service';
import {
  CreateCommentDto,
  CreateDiscussionDto,
  ListDiscussionsDto,
  UpdateCommentDto,
  UpdateDiscussionDto,
  VoteDto,
} from './dto/discussion.dto';

@Controller('discussions')
export class DiscussionsController {
  constructor(private readonly discussions: DiscussionsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  list(@Query() query: ListDiscussionsDto, @CurrentUser() user?: AuthUser) {
    return this.discussions.list(query, user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDiscussionDto) {
    return this.discussions.create(user.id, dto);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.discussions.detail(id, user);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateDiscussionDto,
  ) {
    return this.discussions.update(id, user, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.discussions.remove(id, user);
  }

  @Public()
  @Get(':id/comments')
  comments(@Param('id', ParseUUIDPipe) id: string) {
    return this.discussions.comments(id);
  }

  @Post(':id/comments')
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCommentDto,
  ) {
    return this.discussions.addComment(id, user.id, dto);
  }

  @Patch(':id/comments/:commentId')
  updateComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.discussions.updateComment(id, commentId, user, dto);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(204)
  async removeComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.discussions.removeComment(id, commentId, user);
  }

  @Post(':id/vote')
  @HttpCode(200)
  vote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: VoteDto,
  ) {
    return this.discussions.vote(id, user.id, dto.value);
  }

  @Delete(':id/vote')
  @HttpCode(200)
  unvote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.unvote(id, user.id);
  }
}
