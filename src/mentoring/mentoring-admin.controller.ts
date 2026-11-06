import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.decorators';
import { DecideReportDto, ListReportsDto } from '../reports/dto/report.dto';
import { ReportsService } from '../reports/reports.service';

// Mentoring reports live in the shared Report table, so this keeps the legacy
// /admin/mentoring/reports paths working without a second model.
@Controller('admin/mentoring')
@Roles(Role.ADMIN)
export class MentoringAdminController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports')
  list(@Query() query: ListReportsDto) {
    return this.reports.list({ ...query, targetType: 'MENTORING' });
  }

  @Patch('reports/:id')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideReportDto,
  ) {
    return this.reports.decide(id, user.id, dto);
  }
}
