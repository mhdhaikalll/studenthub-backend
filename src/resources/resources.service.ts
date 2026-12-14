import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { StorageDisk, StorageFileNotFoundError } from '@nestjs/storage';
import { normalizeContentTags, normalizeTag } from '../common/tags';
import {
  InsufficientPointsError,
  PointsService,
} from '../points/points.service';
import { DOWNLOAD_COST } from '../points/points.constants';
import { PersonalizationService } from '../personalization/personalization.service';
import { CANDIDATE_TAG_LIMIT } from '../personalization/personalization.constants';
import {
  affinityKeys,
  personalizedFeed,
} from '../personalization/personalized-feed';
import { BadgesService } from '../badges/badges.service';
import { PrismaService } from '../prisma/prisma.service';
import { TextExtractionService } from './text-extraction.service';
import { CANDIDATE_SELECT, findDuplicate } from './duplicate-check';
import { storageKey, validateUpload } from './file-validation';
import { canonicalHash, sha256 } from './similarity';
import {
  ListResourcesDto,
  UpdateResourceDto,
  UploadResourceDto,
} from './dto/resource.dto';

// Keep in step with the chatbot's excerpt cap; changing it needs sign-off.
export const SUMMARY_EXCERPT_CHARS = 4000;

const CARD_SELECT = {
  id: true,
  title: true,
  description: true,
  fileName: true,
  fileType: true,
  fileSize: true,
  courseCode: true,
  category: true,
  tags: true,
  createdAt: true,
  updatedAt: true,
  uploaderId: true,
  uploader: { select: { id: true, fullName: true, avatarUrl: true } },
  _count: { select: { bookmarks: true, downloads: true } },
} satisfies Prisma.ResourceSelect;

type Card = Prisma.ResourceGetPayload<{ select: typeof CARD_SELECT }>;

type ScoredCard = Card & { matchScore?: number };

type EnrichedCard = ScoredCard & {
  downloadCost: number;
  viewerHasAccess: boolean;
  viewerHasBookmarked: boolean;
};

export interface Viewer {
  id: string;
  role: Role;
}

interface UploadFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly points: PointsService,
    private readonly personalization: PersonalizationService,
    private readonly extraction: TextExtractionService,
    @Inject(StorageDisk) private readonly storage: StorageDisk,
    private readonly badges: BadgesService,
  ) {}

  async list(query: ListResourcesDto, viewer?: Viewer) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const where = this.buildWhere(query);
    const sort = query.sort ?? (viewer ? 'relevance' : 'recent');

    if (sort === 'relevance' && viewer) {
      const affinity = await this.personalization.affinityFor(viewer.id);
      if (affinity.size) {
        const tags = affinityKeys(affinity, CANDIDATE_TAG_LIMIT);
        const { items, meta } = await personalizedFeed({
          personalization: this.personalization,
          affinity,
          page,
          limit,
          sources: {
            total: () => this.prisma.resource.count({ where }),
            matched: (take) =>
              this.prisma.resource.findMany({
                where: { AND: [where, { tags: { hasSome: tags } }] },
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            recent: (take, excludeIds) =>
              this.prisma.resource.findMany({
                where: excludeIds.length
                  ? { AND: [where, { id: { notIn: excludeIds } }] }
                  : where,
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            engagement: (item) =>
              2 * item._count.bookmarks + item._count.downloads,
          },
        });
        return this.project(items, meta, viewer);
      }
    }

    const orderBy: Prisma.ResourceOrderByWithRelationInput[] =
      sort === 'popular'
        ? [
            { downloads: { _count: 'desc' } },
            { createdAt: 'desc' },
            { id: 'asc' },
          ]
        : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, rows] = await Promise.all([
      this.prisma.resource.count({ where }),
      this.prisma.resource.findMany({
        where,
        select: CARD_SELECT,
        orderBy,
        skip,
        take: limit,
      }),
    ]);

    return this.project(
      rows,
      this.personalization.fallbackMeta(page, limit, total),
      viewer,
    );
  }

  async detail(id: string, viewer?: Viewer) {
    const resource = await this.prisma.resource.findFirst({
      where: { id, isHidden: false },
      select: CARD_SELECT,
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    const [projected] = await this.enrich([resource], viewer);
    return projected;
  }

  // The only reader of extractedText. The excerpt ceiling is deliberate: enough
  // to summarise a document, not enough to reproduce it, so this cannot stand
  // in for the paid download and never touches the points ledger.
  async summary(id: string) {
    const resource = await this.prisma.resource.findFirst({
      where: { id, isHidden: false },
      select: { id: true, title: true, extractedText: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    const text = resource.extractedText ?? '';
    return {
      id: resource.id,
      title: resource.title,
      excerpt: text.slice(0, SUMMARY_EXCERPT_CHARS),
      truncated: text.length > SUMMARY_EXCERPT_CHARS,
    };
  }

  async upload(uploader: Viewer, dto: UploadResourceDto, file?: UploadFile) {
    const { extension, mimeType } = validateUpload(file);
    const buffer = file!.buffer;

    const checksum = sha256(buffer);
    const text = await this.extraction.extract(buffer, extension);
    const candidates = await this.prisma.resource.findMany({
      select: CANDIDATE_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const duplicate = findDuplicate(buffer, text, candidates);
    if (duplicate) {
      throw new ConflictException({
        message: `Duplicate resource detected (level ${duplicate.level})`,
        level: duplicate.level,
        duplicates: duplicate.duplicates,
      });
    }

    const key = storageKey(extension);
    await this.storage.put(key, buffer, { contentType: mimeType });

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const resource = await tx.resource.create({
          data: {
            uploaderId: uploader.id,
            title: dto.title,
            description: dto.description || null,
            fileUrl: key,
            fileKey: key,
            fileName: file!.originalname,
            fileType: extension,
            fileSize: file!.size,
            checksumSha256: checksum,
            canonicalHash: text ? canonicalHash(text) : null,
            extractedText: text,
            courseCode: dto.courseCode || null,
            category: dto.category,
            tags: dto.tags ? normalizeContentTags(dto.tags) : [],
          },
          select: CARD_SELECT,
        });

        await this.points.rewardUpload(tx, uploader.id, resource.id, checksum);
        return resource;
      });

      const [projected] = await this.enrich([created], uploader);
      return projected;
    } catch (error) {
      // The row failed, so the stored object must not linger.
      await this.storage.delete(key);
      throw error;
    }
  }

  async update(id: string, actor: Viewer, dto: UpdateResourceDto) {
    await this.requireOwn(id, actor);
    const data: Prisma.ResourceUpdateInput = {
      ...dto,
      ...(dto.courseCode !== undefined
        ? { courseCode: dto.courseCode || null }
        : {}),
      ...(dto.tags ? { tags: normalizeContentTags(dto.tags) } : {}),
    };

    const resource = await this.prisma.resource.update({
      where: { id },
      data,
      select: CARD_SELECT,
    });
    const [projected] = await this.enrich([resource], actor);
    return projected;
  }

  async remove(id: string, actor: Viewer) {
    const resource = await this.requireOwn(id, actor);
    await this.prisma.resource.delete({ where: { id } });
    await this.storage.delete(resource.fileKey);
    // Its downloads went with it, so a badge it earned may no longer hold.
    await this.badges.evaluateContent(actor.id);
  }

  // Admin moderation: a hidden resource leaves the library and downloads but
  // keeps its row and file, so the decision can be reversed.
  async moderate(id: string, isHidden: boolean) {
    const resource = await this.prisma.resource.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    const updated = await this.prisma.resource.update({
      where: { id },
      data: { isHidden },
      select: { id: true, isHidden: true, uploaderId: true },
    });
    // Hidden content stops counting toward badges; unhiding restores it.
    await this.badges.evaluateContent(updated.uploaderId);
    return { id: updated.id, isHidden: updated.isHidden };
  }

  async bookmark(id: string, userId: string) {
    await this.requireExists(id);
    await this.prisma.resourceBookmark.upsert({
      where: { resourceId_userId: { resourceId: id, userId } },
      create: { resourceId: id, userId },
      update: {},
    });
    await this.personalization.invalidate(userId);
  }

  async unbookmark(id: string, userId: string) {
    await this.prisma.resourceBookmark.deleteMany({
      where: { resourceId: id, userId },
    });
    await this.personalization.invalidate(userId);
  }

  async download(id: string, viewer: Viewer) {
    const resource = await this.prisma.resource.findFirst({
      where: { id, isHidden: false },
      select: {
        id: true,
        fileKey: true,
        fileName: true,
        fileType: true,
        uploaderId: true,
      },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }

    // The disk throws for a missing key; the controller needs a 404, not a 500.
    let bytes: Buffer;
    try {
      bytes = await this.storage.getBuffer(resource.fileKey);
    } catch (error) {
      if (error instanceof StorageFileNotFoundError) {
        throw new NotFoundException('File missing from storage');
      }
      throw error;
    }

    if (viewer.role !== Role.ADMIN && viewer.id !== resource.uploaderId) {
      const firstDownload = await this.chargeOnce(resource.id, viewer.id);
      // A download is an affinity signal.
      await this.personalization.invalidate(viewer.id);
      // Only a first download by this student can move the uploader's badge.
      if (firstDownload) {
        await this.badges.evaluateContent(resource.uploaderId);
      }
    }

    return {
      data: bytes,
      fileName: resource.fileName,
      mimeType: mimeOf(resource.fileType),
    };
  }

  // The entitlement insert is the idempotency guard, so a double click cannot debit twice.
  private async chargeOnce(
    resourceId: string,
    userId: string,
  ): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // ON CONFLICT DO NOTHING: a second insert affects 0 rows and skips the charge.
        const inserted = await tx.resourceDownload.createMany({
          data: [{ resourceId, userId, pointsCharged: DOWNLOAD_COST }],
          skipDuplicates: true,
        });
        if (!inserted.count) {
          return false;
        }
        await this.points.chargeDownload(tx, userId, resourceId);
        return true;
      });
    } catch (error) {
      if (error instanceof InsufficientPointsError) {
        throw new HttpException(
          {
            message: 'Insufficient points',
            required: error.required,
            balance: error.balance,
          },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      throw error;
    }
  }

  private async enrich(
    rows: ScoredCard[],
    viewer?: Viewer,
  ): Promise<EnrichedCard[]> {
    if (!viewer) {
      return rows.map((row) => ({
        ...row,
        downloadCost: DOWNLOAD_COST,
        viewerHasAccess: false,
        viewerHasBookmarked: false,
      }));
    }

    const ids = rows.map((row) => row.id);
    const [downloads, bookmarks] = await Promise.all([
      this.prisma.resourceDownload.findMany({
        where: { userId: viewer.id, resourceId: { in: ids } },
        select: { resourceId: true },
      }),
      this.prisma.resourceBookmark.findMany({
        where: { userId: viewer.id, resourceId: { in: ids } },
        select: { resourceId: true },
      }),
    ]);
    const owned = new Set(downloads.map((row) => row.resourceId));
    const bookmarked = new Set(bookmarks.map((row) => row.resourceId));

    return rows.map((row) => ({
      ...row,
      downloadCost: DOWNLOAD_COST,
      viewerHasAccess:
        viewer.role === Role.ADMIN ||
        row.uploaderId === viewer.id ||
        owned.has(row.id),
      viewerHasBookmarked: bookmarked.has(row.id),
    }));
  }

  private async project(
    rows: ScoredCard[],
    meta: object,
    viewer?: Viewer,
  ): Promise<{ data: EnrichedCard[]; meta: object }> {
    return { data: await this.enrich(rows, viewer), meta };
  }

  private buildWhere(query: ListResourcesDto): Prisma.ResourceWhereInput {
    const where: Prisma.ResourceWhereInput = { isHidden: false };

    if (query.category) where.category = query.category;
    if (query.courseCode) where.courseCode = query.courseCode;
    if (query.uploader) where.uploaderId = query.uploader;
    if (query.fileType) where.fileType = query.fileType.toLowerCase();

    if (query.q) {
      where.OR = [
        { title: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    if (query.tag) {
      const slug = normalizeTag(query.tag);
      if (!slug) {
        throw new BadRequestException('Invalid tag');
      }
      where.tags = { has: slug };
    }

    return where;
  }

  private async requireExists(id: string) {
    const resource = await this.prisma.resource.findFirst({
      where: { id, isHidden: false },
      select: { id: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
  }

  private async requireOwn(id: string, actor: Viewer) {
    const resource = await this.prisma.resource.findUnique({
      where: { id },
      select: { id: true, uploaderId: true, fileKey: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    if (resource.uploaderId !== actor.id) {
      throw new ForbiddenException('Not your resource');
    }
    return resource;
  }
}

function mimeOf(fileType: string): string {
  switch (fileType) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'csv':
      return 'text/csv';
    default:
      return 'application/octet-stream';
  }
}
