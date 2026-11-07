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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import {
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import {
  AgendaDto,
  PlannerListDto,
  PlannerTaskDto,
} from './dto/planner-response.dto';
import {
  AgendaQueryDto,
  CreateTaskDto,
  ListTasksDto,
  UpdateTaskDto,
} from './dto/planner.dto';
import { PlannerService } from './planner.service';

@ApiTags('Planner')
@ApiBearerAuth('bearer')
@Controller('planner')
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  @Get('tasks')
  @ApiOperation({
    summary: 'List your tasks',
    description:
      'Always scoped to the caller. `from`/`to` filter on the deadline day in Asia/Kuala_Lumpur, which is also what the calendar view uses.',
  })
  @ApiResponse({ status: 200, type: PlannerListDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  list(@CurrentUser() user: AuthUser, @Query() query: ListTasksDto) {
    return this.planner.list(user.id, query);
  }

  @Get('agenda')
  @ApiOperation({
    summary: 'Your tasks and mentoring sessions in one ordered list',
    description:
      'Merged at read time, so a session is never duplicated or left stale. Sessions carry `editable: false` and a `link` back to mentoring. Defaults to the last 7 and next 30 days.',
  })
  @ApiResponse({ status: 200, type: AgendaDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  agenda(@CurrentUser() user: AuthUser, @Query() query: AgendaQueryDto) {
    return this.planner.agenda(user.id, query);
  }

  @Post('tasks')
  @ApiOperation({ summary: 'Create a task' })
  @ApiResponse({ status: 201, type: PlannerTaskDto })
  @ApiUnauthorizedError()
  @ApiValidationError()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTaskDto) {
    return this.planner.create(user.id, dto);
  }

  @Get('tasks/:id')
  @ApiOperation({ summary: 'Get one of your tasks' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: PlannerTaskDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.planner.detail(user.id, id);
  }

  @Patch('tasks/:id')
  @ApiOperation({
    summary: 'Update a task',
    description:
      'Status moves forward only (`TODO` -> `IN_PROGRESS` -> `COMPLETED`) or reopens a completed task. Completing stamps `completedAt`; changing the deadline resets the reminder.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: PlannerTaskDto })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  @ApiValidationError()
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.planner.update(user.id, id, dto);
  }

  @Delete('tasks/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a task' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Task deleted.' })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.planner.remove(user.id, id);
  }
}
