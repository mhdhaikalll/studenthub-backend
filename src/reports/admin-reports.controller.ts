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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  ApiNotFoundError,
  ApiValidationError,
} from '../common/swagger/api-responses';
import { DecideReportDto, ListReportsDto } from './dto/report.dto';
import { ReportsService } from './reports.service';

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Controller('admin/reports')
@Roles(Role.ADMIN)
@UseGuards(RolesGuard)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @ApiOperation({
    summary: 'List reports from every module',
    description: 'Optionally filtered by status and target type, newest first.',
  })
  @ApiResponse({
    status: 200,
    description: 'Reports with reporter and target.',
  })
  list(@Query() query: ListReportsDto) {
    return this.reports.list(query);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Resolve a report',
    description:
      'ACTIONED hides the reported discussion, locks the workspace or deactivates the mentor profile. With `suspendDays`, the owner account is also locked for that many days; auth rejects it until then.',
  })
  @ApiResponse({ status: 200, description: 'Report resolved.' })
  @ApiNotFoundError()
  @ApiValidationError()
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideReportDto,
  ) {
    return this.reports.decide(id, user.id, dto);
  }
}
