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
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, Public } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import {
  ApiForbiddenError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { DiscussionsService } from './discussions.service';
import {
  CreateCommentDto,
  CreateDiscussionDto,
  ListDiscussionsDto,
  UpdateCommentDto,
  UpdateDiscussionDto,
  VoteDto,
} from './dto/discussion.dto';
import {
  DiscussionCommentDto,
  DiscussionDto,
  DiscussionListDto,
  DiscussionVoteResultDto,
} from './dto/discussion-response.dto';

@ApiTags('Discussions')
@Controller('discussions')
export class DiscussionsController {
  constructor(private readonly discussions: DiscussionsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  @ApiOperation({
    summary: 'List discussions',
    description:
      'Public. A valid token adds per-viewer vote state; anonymous callers get neutral defaults and `sort=recent`.',
  })
  @ApiResponse({ status: 200, type: DiscussionListDto })
  @ApiValidationError()
  list(@Query() query: ListDiscussionsDto, @CurrentUser() user?: AuthUser) {
    return this.discussions.list(query, user);
  }

  @Post()
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Create a discussion' })
  @ApiResponse({ status: 201, type: DiscussionDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDiscussionDto) {
    return this.discussions.create(user.id, dto);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  @ApiOperation({
    summary: 'Get a discussion',
    description:
      'Returns the full body, unlike the list endpoint which returns an excerpt.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: DiscussionDto })
  @ApiNotFoundError()
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.discussions.detail(id, user);
  }

  @Patch(':id')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Edit your discussion',
    description:
      'Only the author may edit. Sending `courseCode: ""` clears it.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: DiscussionDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  @ApiValidationError()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateDiscussionDto,
  ) {
    return this.discussions.update(id, user, dto);
  }

  @Delete(':id')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete your discussion' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Discussion deleted.' })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.discussions.remove(id, user);
  }

  @Public()
  @Get(':id/comments')
  @ApiOperation({
    summary: 'List visible comments',
    description: 'Ordered oldest first. Hidden comments are never returned.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: [DiscussionCommentDto] })
  @ApiNotFoundError()
  comments(@Param('id', ParseUUIDPipe) id: string) {
    return this.discussions.comments(id);
  }

  @Post(':id/comments')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Add a comment',
    description:
      'Increments `commentCount` in the same transaction and notifies the discussion author when the commenter is someone else.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 201, type: DiscussionCommentDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  @ApiValidationError()
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCommentDto,
  ) {
    return this.discussions.addComment(id, user.id, dto);
  }

  @Patch(':id/comments/:commentId')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Edit your comment',
    description:
      'Both `:id` and `:commentId` must agree; otherwise the comment is not found.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'commentId', format: 'uuid' })
  @ApiResponse({ status: 200, type: DiscussionCommentDto })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  @ApiValidationError()
  updateComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.discussions.updateComment(id, commentId, user, dto);
  }

  @Delete(':id/comments/:commentId')
  @ApiBearerAuth('bearer')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete your comment' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'commentId', format: 'uuid' })
  @ApiResponse({
    status: 204,
    description: 'Comment deleted and the count decremented.',
  })
  @ApiUnauthorizedError()
  @ApiForbiddenError()
  @ApiNotFoundError()
  async removeComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.discussions.removeComment(id, commentId, user);
  }

  @Post(':id/vote')
  @ApiBearerAuth('bearer')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Vote on a discussion',
    description:
      'Idempotent toggle: sending the value already stored removes the vote. `score` is recomputed from the vote rows in the same transaction.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: VoteDto })
  @ApiResponse({ status: 200, type: DiscussionVoteResultDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  @ApiValidationError()
  vote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: VoteDto,
  ) {
    return this.discussions.vote(id, user.id, dto.value);
  }

  @Delete(':id/vote')
  @ApiBearerAuth('bearer')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Remove your vote',
    description: 'Removes the vote unconditionally and recomputes `score`.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: DiscussionVoteResultDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  unvote(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.unvote(id, user.id);
  }
}
