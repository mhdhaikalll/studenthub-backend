import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import {
  ApiConflictError,
  ApiNotFoundError,
  ApiUnauthorizedError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { CreateReportDto, ListReportsDto } from './dto/report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth('bearer')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @ApiOperation({
    summary: 'Report a discussion, resource, workspace or user',
    description:
      'One endpoint for every module, so the report button can reuse it. The reported owner is derived from the target; admins are notified.',
  })
  @ApiResponse({ status: 201, description: 'Report filed.' })
  @ApiUnauthorizedError()
  @ApiNotFoundError()
  @ApiConflictError()
  @ApiValidationError()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.reports.create(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List the reports you filed' })
  @ApiResponse({ status: 200, description: 'Newest first.' })
  @ApiUnauthorizedError()
  mine(@CurrentUser() user: AuthUser, @Query() query: ListReportsDto) {
    return this.reports.mine(user.id, query);
  }
}
