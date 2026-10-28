import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { MentoringReportStatus, Role } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '@prisma/client';

class ModerationDto {
  @IsIn(['REVIEWED', 'DISMISSED', 'ACTIONED'])
  status!: 'REVIEWED' | 'DISMISSED' | 'ACTIONED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  adminNote?: string;
}

class AdminReportsQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'REVIEWED', 'DISMISSED', 'ACTIONED'])
  status?: MentoringReportStatus;
}

@Controller('admin/mentoring')
@Roles(Role.ADMIN)
export class MentoringAdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('reports')
  reports(@Query() query: AdminReportsQueryDto) {
    return this.prisma.mentoringReport.findMany({
      where: query.status ? { status: query.status } : {},
      select: {
        id: true,
        reporterId: true,
        targetUserId: true,
        workspaceId: true,
        sessionId: true,
        reason: true,
        details: true,
        status: true,
        adminNote: true,
        reviewedAt: true,
        createdAt: true,
        reporter: { select: { id: true, fullName: true } },
        target: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ACTIONED deactivates the reported mentor profile, keeping the history.
  @Patch('reports/:id')
  async decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerationDto,
  ) {
    const report = await this.prisma.mentoringReport.update({
      where: { id },
      data: {
        status: dto.status,
        adminNote: dto.adminNote ?? null,
        reviewedAt: new Date(),
      },
      select: { id: true, targetUserId: true, reporterId: true, status: true },
    });

    if (dto.status === 'ACTIONED') {
      await this.prisma.mentoringProfile.updateMany({
        where: { userId: report.targetUserId },
        data: { isActive: false },
      });
    }

    await this.notifications.create({
      userId: report.reporterId,
      type: NotificationType.MENTORING_REPORT,
      title: 'Report resolved',
      message: `Your report was ${dto.status.toLowerCase()}`,
      referenceId: report.id,
    });

    return report;
  }
}
