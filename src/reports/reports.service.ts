import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Report, ReportStatus, ReportTargetType } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { BadgesService } from '../badges/badges.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateReportDto,
  DecideReportDto,
  ListReportsDto,
} from './dto/report.dto';

const ADMIN_TARGET_ERROR = 'You cannot report this target';

function paginationMeta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly badges: BadgesService,
  ) {}

  // The owner is derived from the target row, never supplied by the client.
  async create(reporterId: string, dto: CreateReportDto) {
    const targetUserId = await this.resolveOwner(reporterId, dto);
    if (targetUserId === reporterId) {
      throw new BadRequestException('You cannot report your own content');
    }

    const duplicate = await this.prisma.report.findFirst({
      where: {
        reporterId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        status: ReportStatus.PENDING,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException('You already reported this');
    }

    let report: Report;
    try {
      report = await this.prisma.report.create({
        data: {
          reporterId,
          targetType: dto.targetType,
          targetId: dto.targetId,
          targetUserId,
          reason: dto.reason,
          details: dto.details,
          contextId: dto.contextId ?? null,
        },
      });
    } catch (error) {
      // The read-then-write check races; the unique index is the real guard.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('You already reported this');
      }
      throw error;
    }

    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    for (const admin of admins) {
      await this.notifications.create({
        userId: admin.id,
        type: 'REPORT',
        title: 'New report needs review',
        message: `A ${dto.reason.toLowerCase().replace(/_/g, ' ')} report was filed on a ${dto.targetType.toLowerCase()}`,
        referenceId: report.id,
        url: '/admin/reports',
      });
    }

    return report;
  }

  async mine(userId: string, query: ListReportsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ReportWhereInput = {
      reporterId: userId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.targetType ? { targetType: query.targetType } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.report.count({ where }),
      this.prisma.report.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { data: rows, meta: paginationMeta(page, limit, total) };
  }

  async list(query: ListReportsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ReportWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.targetType ? { targetType: query.targetType } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.report.count({ where }),
      this.prisma.report.findMany({
        where,
        select: {
          id: true,
          targetType: true,
          targetId: true,
          reason: true,
          details: true,
          status: true,
          adminNote: true,
          actionTaken: true,
          reviewedAt: true,
          createdAt: true,
          reporter: { select: { id: true, fullName: true } },
          targetUser: {
            select: { id: true, fullName: true, suspendedUntil: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows,
      meta: paginationMeta(page, limit, total),
    };
  }

  // Resolving a report can also suspend the account for a bounded window;
  // expiry needs no cleanup because access checks compare the timestamp.
  async decide(id: string, reviewerId: string, dto: DecideReportDto) {
    const report = await this.prisma.report.findUnique({
      where: { id },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        targetUserId: true,
        reporterId: true,
      },
    });
    if (!report) {
      throw new NotFoundException('Report not found');
    }
    if (dto.suspendDays !== undefined && dto.status !== 'ACTIONED') {
      throw new BadRequestException('suspendDays requires ACTIONED');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: report.targetUserId },
      select: { role: true },
    });

    const suspendedUntil =
      dto.status === 'ACTIONED' && dto.suspendDays
        ? new Date(Date.now() + dto.suspendDays * 24 * 60 * 60 * 1000)
        : null;

    if (suspendedUntil && target?.role === 'ADMIN') {
      throw new BadRequestException(ADMIN_TARGET_ERROR);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const actionTaken =
        dto.status === 'ACTIONED'
          ? await this.applyContentAction(
              tx,
              report.targetType,
              report.targetId,
              report.targetUserId,
            )
          : null;
      if (suspendedUntil) {
        await tx.user.update({
          where: { id: report.targetUserId },
          data: { suspendedUntil },
        });
      }
      return tx.report.update({
        where: { id },
        data: {
          status: dto.status,
          adminNote: dto.adminNote ?? null,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
          actionTaken,
        },
        select: {
          id: true,
          targetUserId: true,
          reporterId: true,
          status: true,
          actionTaken: true,
        },
      });
    });

    // Hidden content no longer counts toward the owner's badges.
    if (
      dto.status === 'ACTIONED' &&
      (report.targetType === ReportTargetType.DISCUSSION ||
        report.targetType === ReportTargetType.RESOURCE)
    ) {
      await this.badges.evaluateContent(report.targetUserId);
    }

    await this.notifications.create({
      userId: report.reporterId,
      type: 'REPORT',
      title: 'Report resolved',
      message: `Your report was ${dto.status.toLowerCase()}`,
      referenceId: report.id,
    });

    return updated;
  }

  private async resolveOwner(
    reporterId: string,
    dto: CreateReportDto,
  ): Promise<string> {
    switch (dto.targetType) {
      case ReportTargetType.DISCUSSION: {
        const row = await this.prisma.discussion.findUnique({
          where: { id: dto.targetId },
          select: { authorId: true },
        });
        if (!row) throw new NotFoundException('Discussion not found');
        return row.authorId;
      }
      case ReportTargetType.RESOURCE: {
        const row = await this.prisma.resource.findUnique({
          where: { id: dto.targetId },
          select: { uploaderId: true },
        });
        if (!row) throw new NotFoundException('Resource not found');
        return row.uploaderId;
      }
      case ReportTargetType.WORKSPACE: {
        const row = await this.prisma.workspace.findUnique({
          where: { id: dto.targetId },
          select: { ownerId: true },
        });
        if (!row) throw new NotFoundException('Workspace not found');
        return row.ownerId;
      }
      // A mentoring report targets the counterpart in a shared space; the id
      // is a workspace, not a user, so the pair is still derived not supplied.
      case ReportTargetType.MENTORING: {
        const row = await this.prisma.mentoringWorkspace.findFirst({
          where: {
            id: dto.targetId,
            OR: [{ mentorId: reporterId }, { menteeId: reporterId }],
          },
          select: { id: true, mentorId: true, menteeId: true },
        });
        if (!row) throw new NotFoundException('Mentoring space not found');
        if (dto.contextId) {
          const session = await this.prisma.mentoringSession.findFirst({
            where: { id: dto.contextId, workspaceId: row.id },
            select: { id: true },
          });
          if (!session) {
            throw new BadRequestException(
              'Session does not belong to this space',
            );
          }
        }
        return row.mentorId === reporterId ? row.menteeId : row.mentorId;
      }
      default:
        throw new BadRequestException('Unsupported report target');
    }
  }

  // Content is hidden, never deleted, so evidence survives the review.
  private async applyContentAction(
    tx: Prisma.TransactionClient,
    targetType: ReportTargetType,
    targetId: string,
    targetUserId: string,
  ): Promise<string> {
    switch (targetType) {
      case ReportTargetType.DISCUSSION:
        await tx.discussion.update({
          where: { id: targetId },
          data: { isHidden: true },
        });
        return 'Discussion hidden';
      case ReportTargetType.RESOURCE:
        await tx.resource.update({
          where: { id: targetId },
          data: { isHidden: true },
        });
        return 'Resource hidden';
      case ReportTargetType.WORKSPACE:
        await tx.workspace.update({
          where: { id: targetId },
          data: { isLocked: true },
        });
        return 'Workspace locked';
      case ReportTargetType.MENTORING: {
        // Only the mentor side has a profile; reporting a mentee is account-only.
        const { count } = await tx.mentoringProfile.updateMany({
          where: { userId: targetUserId },
          data: { isActive: false },
        });
        return count
          ? 'Mentor profile deactivated'
          : 'Account action only (reported user is not a mentor)';
      }
      default:
        throw new BadRequestException('Unsupported report target');
    }
  }
}
