import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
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

// Content types an admin may delete outright when actioning a report.
const DELETABLE: ReportTargetType[] = [
  ReportTargetType.DISCUSSION,
  ReportTargetType.RESOURCE,
];

/** What the reported item looks like now, so the admin can see what they act on. */
export type ReportTargetPreview = {
  title: string | null;
  isHidden: boolean;
  /** The row no longer exists (deleted by its owner or by an earlier decision). */
  deleted: boolean;
};

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly badges: BadgesService,
    @Inject(StorageDisk) private readonly storage: StorageDisk,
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
            select: {
              id: true,
              fullName: true,
              email: true,
              suspendedUntil: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const previews = await this.previews(rows);
    return {
      data: rows.map((row) => ({
        ...row,
        target: previews.get(`${row.targetType}:${row.targetId}`) ?? null,
      })),
      meta: paginationMeta(page, limit, total),
    };
  }

  // Two batched reads per page, not one per row. Workspace and mentoring
  // targets carry no preview; only content that can be deleted is described.
  private async previews(
    rows: { targetType: ReportTargetType; targetId: string }[],
  ): Promise<Map<string, ReportTargetPreview>> {
    const idsOf = (type: ReportTargetType) => [
      ...new Set(
        rows.filter((r) => r.targetType === type).map((r) => r.targetId),
      ),
    ];
    const discussionIds = idsOf(ReportTargetType.DISCUSSION);
    const resourceIds = idsOf(ReportTargetType.RESOURCE);
    const [discussions, resources] = await Promise.all([
      discussionIds.length
        ? this.prisma.discussion.findMany({
            where: { id: { in: discussionIds } },
            select: { id: true, title: true, isHidden: true },
          })
        : [],
      resourceIds.length
        ? this.prisma.resource.findMany({
            where: { id: { in: resourceIds } },
            select: { id: true, title: true, isHidden: true },
          })
        : [],
    ]);

    const map = new Map<string, ReportTargetPreview>();
    const fill = (
      type: ReportTargetType,
      ids: string[],
      found: { id: string; title: string; isHidden: boolean }[],
    ) => {
      const byId = new Map(found.map((row) => [row.id, row]));
      for (const id of ids) {
        const row = byId.get(id);
        map.set(
          `${type}:${id}`,
          row
            ? { title: row.title, isHidden: row.isHidden, deleted: false }
            : { title: null, isHidden: false, deleted: true },
        );
      }
    };
    fill(ReportTargetType.DISCUSSION, discussionIds, discussions);
    fill(ReportTargetType.RESOURCE, resourceIds, resources);
    return map;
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
    const deleting = dto.deleteContent === true;
    if (deleting && dto.status !== 'ACTIONED') {
      throw new BadRequestException('deleteContent requires ACTIONED');
    }
    if (deleting && !DELETABLE.includes(report.targetType)) {
      throw new BadRequestException(
        'Only a reported discussion or resource can be deleted',
      );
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

    const reviewedAt = new Date();
    const { updated, fileKey, siblings } = await this.prisma.$transaction(
      async (tx) => {
        let actionTaken: string | null = null;
        let fileKey: string | null = null;
        if (dto.status === 'ACTIONED' && deleting) {
          ({ actionTaken, fileKey } = await this.deleteContent(
            tx,
            report.targetType,
            report.targetId,
          ));
        } else if (dto.status === 'ACTIONED') {
          actionTaken = await this.applyContentAction(
            tx,
            report.targetType,
            report.targetId,
            report.targetUserId,
          );
        }
        if (suspendedUntil) {
          await tx.user.update({
            where: { id: report.targetUserId },
            data: { suspendedUntil },
          });
        }

        // Once the content is gone, other open reports on it have nothing
        // left to decide, so they close with the same outcome.
        const siblings = deleting
          ? await tx.report.findMany({
              where: {
                id: { not: id },
                targetType: report.targetType,
                targetId: report.targetId,
                status: ReportStatus.PENDING,
              },
              select: { id: true, reporterId: true },
            })
          : [];
        if (siblings.length) {
          await tx.report.updateMany({
            where: { id: { in: siblings.map((s) => s.id) } },
            data: {
              status: ReportStatus.ACTIONED,
              adminNote: dto.adminNote ?? null,
              reviewedById: reviewerId,
              reviewedAt,
              actionTaken,
            },
          });
        }

        const updated = await tx.report.update({
          where: { id },
          data: {
            status: dto.status,
            adminNote: dto.adminNote ?? null,
            reviewedById: reviewerId,
            reviewedAt,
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
        return { updated, fileKey, siblings };
      },
    );

    // The row is already gone, so a storage failure must not fail the decision.
    if (fileKey) {
      try {
        await this.storage.delete(fileKey);
      } catch (error) {
        this.logger.error(
          `Report ${id}: deleted resource left an orphaned file ${fileKey}: ${String(error)}`,
        );
      }
    }

    // Hidden content no longer counts toward the owner's badges.
    if (
      dto.status === 'ACTIONED' &&
      (report.targetType === ReportTargetType.DISCUSSION ||
        report.targetType === ReportTargetType.RESOURCE)
    ) {
      await this.badges.evaluateContent(report.targetUserId);
    }

    for (const target of [
      { id: report.id, reporterId: report.reporterId },
      ...siblings,
    ]) {
      await this.notifications.create({
        userId: target.reporterId,
        type: 'REPORT',
        title: 'Report resolved',
        message: `Your report was ${dto.status.toLowerCase()}`,
        referenceId: target.id,
      });
    }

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

  // The default action hides content so evidence survives the review; deletion
  // is a separate, explicit choice (deleteContent). updateMany keeps a
  // revisited decision from failing when the content has since been removed.
  private async applyContentAction(
    tx: Prisma.TransactionClient,
    targetType: ReportTargetType,
    targetId: string,
    targetUserId: string,
  ): Promise<string> {
    switch (targetType) {
      case ReportTargetType.DISCUSSION: {
        const { count } = await tx.discussion.updateMany({
          where: { id: targetId },
          data: { isHidden: true },
        });
        return count ? 'Discussion hidden' : 'Discussion was already deleted';
      }
      case ReportTargetType.RESOURCE: {
        const { count } = await tx.resource.updateMany({
          where: { id: targetId },
          data: { isHidden: true },
        });
        return count ? 'Resource hidden' : 'Resource was already deleted';
      }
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

  // Irreversible. Comments, votes, bookmarks and downloads cascade with the
  // row; a resource's file key is returned so it is removed after commit.
  private async deleteContent(
    tx: Prisma.TransactionClient,
    targetType: ReportTargetType,
    targetId: string,
  ): Promise<{ actionTaken: string; fileKey: string | null }> {
    if (targetType === ReportTargetType.DISCUSSION) {
      const { count } = await tx.discussion.deleteMany({
        where: { id: targetId },
      });
      return {
        actionTaken: count
          ? 'Discussion deleted'
          : 'Discussion was already deleted',
        fileKey: null,
      };
    }
    const resource = await tx.resource.findUnique({
      where: { id: targetId },
      select: { fileKey: true },
    });
    if (!resource) {
      return { actionTaken: 'Resource was already deleted', fileKey: null };
    }
    await tx.resource.delete({ where: { id: targetId } });
    return {
      actionTaken: 'Resource and its file deleted',
      fileKey: resource.fileKey,
    };
  }
}
