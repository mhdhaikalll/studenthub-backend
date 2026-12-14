import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { StorageDisk } from '@nestjs/storage';
import { Queue } from 'bullmq';
import { Prisma } from '@prisma/client';
import { MENTORING_QUEUE } from '../mentoring/mentoring.constants';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  chatReadiness,
  grade,
  mailNote,
  NOT_CONFIGURED,
  ProbeOutcome,
  ProbeSpec,
  smtpTarget,
  systemLevel,
  tcpReachable,
  timed,
} from './system/probes';
import { SystemInfoService } from './system/system-info.service';
import { SystemInfraService } from './system/system-infra.service';
import {
  DeleteMode,
  ListDiscussionsDto,
  ListMentorsDto,
  ListResourcesAdminDto,
  ListUsersDto,
  ListWorkspacesDto,
  UpdateUserDto,
} from './dto/admin.dto';

// A dependency that has not answered within timeoutMs is reported as down, not
// awaited; one that answers after slowAfterMs is up but marked slow.
const PROBES = {
  database: {
    key: 'database',
    label: 'Database',
    role: 'Primary datastore',
    tier: 'critical',
    slowAfterMs: 250,
    timeoutMs: 2_000,
  },
  redis: {
    key: 'redis',
    label: 'Redis',
    role: 'Queue, sockets and rate limits',
    tier: 'important',
    slowAfterMs: 100,
    timeoutMs: 2_000,
  },
  storage: {
    key: 'storage',
    label: 'Storage',
    role: 'File storage',
    tier: 'important',
    slowAfterMs: 1_000,
    timeoutMs: 2_000,
  },
  // The chatbot's readiness embeds one string, which legitimately takes a few seconds.
  chat: {
    key: 'chat',
    label: 'Assistant',
    role: 'Chatbot API and vector search',
    tier: 'important',
    slowAfterMs: 1_500,
    timeoutMs: 4_000,
  },
  mail: {
    key: 'mail',
    label: 'Mail relay',
    role: 'Verification and reset emails',
    tier: 'important',
    slowAfterMs: 1_000,
    timeoutMs: 2_000,
  },
} satisfies Record<string, ProbeSpec>;

const MAIL_PROBE_CACHE_MS = 60_000;

const USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  studentId: true,
  program: true,
  yearOfStudy: true,
  role: true,
  isEmailVerified: true,
  points: true,
  suspendedUntil: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

// Never select passwordHash or tokens; the doc forbids admins reading them.
const DISCUSSION_SELECT = {
  id: true,
  title: true,
  category: true,
  courseCode: true,
  isHidden: true,
  score: true,
  commentCount: true,
  createdAt: true,
  author: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.DiscussionSelect;

// The file key and extracted text stay server-side; the admin list needs neither.
const RESOURCE_SELECT = {
  id: true,
  title: true,
  fileName: true,
  fileType: true,
  fileSize: true,
  category: true,
  courseCode: true,
  isHidden: true,
  createdAt: true,
  uploader: { select: { id: true, fullName: true, email: true } },
  _count: { select: { downloads: true, bookmarks: true } },
} satisfies Prisma.ResourceSelect;

const COMMENT_SELECT = {
  id: true,
  content: true,
  isHidden: true,
  createdAt: true,
  author: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.DiscussionCommentSelect;

const MENTOR_SELECT = {
  id: true,
  userId: true,
  expertise: true,
  level: true,
  isActive: true,
  maxMentees: true,
  ratingAvg: true,
  ratingCount: true,
  sessionsHeld: true,
  user: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.MentoringProfileSelect;

// Deliberately excludes message bodies: the doc forbids reading workspace messages.
const WORKSPACE_SELECT = {
  id: true,
  name: true,
  courseCode: true,
  visibility: true,
  isLocked: true,
  createdAt: true,
  owner: { select: { id: true, fullName: true, email: true } },
  _count: { select: { members: true, messages: true } },
} satisfies Prisma.WorkspaceSelect;

function paging(page = 1, limit = 20) {
  return { page, limit, skip: (page - 1) * limit };
}

function meta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);
  private lastCpu = process.cpuUsage();
  private lastCpuAt = performance.now();
  private mailCache: { at: number; value: Promise<ProbeOutcome> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    @Inject(StorageDisk) private readonly storage: StorageDisk,
    private readonly infraService: SystemInfraService,
    private readonly infoService: SystemInfoService,
    @Optional()
    @InjectQueue(MENTORING_QUEUE)
    private readonly queue?: Queue,
  ) {}

  async health() {
    const [database, redis, storage, chat, mail] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`, PROBES.database.timeoutMs),
      // Reporting "up" for a dependency that is not installed is a false signal.
      this.redis.configured
        ? timed(() => this.redis.ping(), PROBES.redis.timeoutMs)
        : Promise.resolve(NOT_CONFIGURED),
      // A HEAD for a key that never exists: proves the disk answers without writing.
      timed(
        () => this.storage.exists('health/probe'),
        PROBES.storage.timeoutMs,
      ),
      this.chatProbe(),
      this.mailProbe(),
    ]);
    const probes = [
      grade(PROBES.database, database),
      grade(PROBES.redis, redis),
      grade(PROBES.storage, storage),
      grade(PROBES.chat, chat),
      {
        ...grade(PROBES.mail, mail),
        note: mailNote(smtpTarget(process.env.SMTP_URL)),
      },
    ];
    const memory = process.memoryUsage();
    return {
      // Kept for older clients: degraded only when the database fails. `level` is the graded view.
      status: database.result === 'up' ? 'ok' : 'degraded',
      level: systemLevel(probes),
      checks: {
        database: database.result,
        redis: redis.result,
        storage: storage.result,
      },
      probes,
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      memory: {
        rssMb: Math.round(memory.rss / 1024 / 1024),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  private chatProbe(): Promise<ProbeOutcome> {
    const url = process.env.CHATBOT_READY_URL?.trim();
    if (!url) return Promise.resolve(NOT_CONFIGURED);
    const { timeoutMs } = PROBES.chat;
    return timed(() => chatReadiness(url, timeoutMs), timeoutMs);
  }

  // Cached: the relay may be a third-party provider, and admins poll every 20 s.
  private mailProbe(): Promise<ProbeOutcome> {
    const target = smtpTarget(process.env.SMTP_URL);
    if (!target) return Promise.resolve(NOT_CONFIGURED);
    const now = Date.now();
    if (this.mailCache && now - this.mailCache.at < MAIL_PROBE_CACHE_MS) {
      return this.mailCache.value;
    }
    const { timeoutMs } = PROBES.mail;
    const value = timed(
      () => tcpReachable(target.host, target.port, timeoutMs),
      timeoutMs,
    );
    this.mailCache = { at: now, value };
    return value;
  }

  infra() {
    return this.infraService.snapshot();
  }

  info() {
    return this.infoService.info();
  }

  // Detailed view: the process itself plus queue depth, which `checks` cannot show.
  async metrics() {
    return {
      eventLoopLagMs: await this.eventLoopLagMs(),
      cpuPercent: this.cpuPercent(),
      queue: await this.queueCounts(),
    };
  }

  // Null when BullMQ is not registered, which is the no-Redis single-process mode.
  private async queueCounts(): Promise<Record<string, number> | null> {
    if (!this.queue) {
      return null;
    }
    try {
      return await this.queue.getJobCounts(
        'waiting',
        'active',
        'delayed',
        'failed',
        'completed',
      );
    } catch {
      return null;
    }
  }

  // A single sample is cumulative, so the delta since the previous call is used.
  private cpuPercent(): number {
    const delta = process.cpuUsage(this.lastCpu);
    const elapsedMs = performance.now() - this.lastCpuAt;
    this.lastCpu = process.cpuUsage();
    this.lastCpuAt = performance.now();
    if (elapsedMs <= 0) {
      return 0;
    }
    return (
      Math.round(((delta.user + delta.system) / 1000 / elapsedMs) * 1000) / 10
    );
  }

  // Anything above ~100ms means the event loop is saturated.
  private eventLoopLagMs(): Promise<number> {
    return new Promise((resolve) => {
      const started = performance.now();
      setImmediate(() =>
        resolve(Math.round((performance.now() - started) * 10) / 10),
      );
    });
  }

  async users(query: ListUsersDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.UserWhereInput = {
      // Soft-deleted accounts are anonymised placeholders, not manageable users.
      deletedAt: null,
      ...(query.role ? { role: query.role } : {}),
      ...(query.isEmailVerified !== undefined
        ? { isEmailVerified: query.isEmailVerified }
        : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { studentId: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return { data: rows, meta: meta(page, limit, total) };
  }

  // Only one superadmin exists, so demoting them would leave the system unadministered.
  async updateUser(targetId: string, actorId: string, dto: UpdateUserDto) {
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: true, deletedAt: true },
    });
    if (!target || target.deletedAt) {
      throw new NotFoundException('User not found');
    }
    if (dto.role === 'STUDENT' && target.role === 'ADMIN') {
      if (targetId === actorId) {
        throw new BadRequestException('You cannot demote yourself');
      }
      const admins = await this.prisma.user.count({ where: { role: 'ADMIN' } });
      if (admins <= 1) {
        throw new BadRequestException('The only admin cannot be demoted');
      }
    }

    return this.prisma.user.update({
      where: { id: targetId },
      data: {
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.isEmailVerified !== undefined
          ? { isEmailVerified: dto.isEmailVerified }
          : {}),
        // A role or verification change must invalidate tokens already issued.
        ...(dto.role !== undefined || dto.isEmailVerified === false
          ? { tokenVersion: { increment: 1 } }
          : {}),
      },
      select: USER_SELECT,
    });
  }

  // soft: anonymise + lock, content stays under a "Deleted user" placeholder.
  // hard: remove the row; the schema's onDelete: Cascade removes the rest.
  async deleteUser(
    targetId: string,
    actorId: string,
    mode: DeleteMode = 'soft',
  ) {
    if (targetId === actorId) {
      throw new BadRequestException('You cannot delete yourself');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: true, deletedAt: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }
    if (target.role === 'ADMIN') {
      // Admins are demoted first, which already enforces the last-admin rule.
      throw new BadRequestException('Demote an admin before deleting them');
    }

    if (mode === 'hard') {
      // The cascade removes the Resource rows, so the keys must be read first.
      const files = await this.prisma.resource.findMany({
        where: { uploaderId: targetId },
        select: { fileKey: true },
      });
      await this.prisma.user.delete({ where: { id: targetId } });
      const orphaned = await this.deleteFiles(files.map((f) => f.fileKey));
      return { id: targetId, mode, deleted: true, orphanedFiles: orphaned };
    }

    if (target.deletedAt) {
      throw new BadRequestException('User is already deleted');
    }
    // email and studentId are unique, so the placeholders embed the id.
    await this.prisma.user.update({
      where: { id: targetId },
      data: {
        deletedAt: new Date(),
        email: `deleted+${targetId}@deleted.invalid`,
        studentId: `deleted-${targetId}`,
        fullName: 'Deleted user',
        passwordHash: null,
        bio: null,
        avatarUrl: null,
        interest: [],
        isEmailVerified: false,
        tokenVersion: { increment: 1 },
      },
    });
    return { id: targetId, mode, deleted: true };
  }

  // The user is already gone, so a storage failure must not fail the request.
  // Returns the keys that could not be removed so they can be cleaned up by hand.
  private async deleteFiles(keys: string[]): Promise<string[]> {
    const results = await Promise.allSettled(
      keys.map((key) => this.storage.delete(key)),
    );
    const failed = keys.filter((_, i) => results[i].status === 'rejected');
    if (failed.length > 0) {
      this.logger.error(
        `Hard delete left ${failed.length} orphaned file(s): ${failed.join(', ')}`,
      );
    }
    return failed;
  }

  async discussions(query: ListDiscussionsDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.DiscussionWhereInput = {
      ...(query.isHidden !== undefined ? { isHidden: query.isHidden } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { content: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.discussion.count({ where }),
      this.prisma.discussion.findMany({
        where,
        select: DISCUSSION_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return { data: rows, meta: meta(page, limit, total) };
  }

  // Hidden rows included; the pending report count lets the list flag what is under review.
  async resources(query: ListResourcesAdminDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.ResourceWhereInput = {
      ...(query.isHidden !== undefined ? { isHidden: query.isHidden } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { fileName: { contains: query.search, mode: 'insensitive' } },
              { courseCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.resource.count({ where }),
      this.prisma.resource.findMany({
        where,
        select: RESOURCE_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    const pending = rows.length
      ? await this.prisma.report.groupBy({
          by: ['targetId'],
          where: {
            targetType: 'RESOURCE',
            status: 'PENDING',
            targetId: { in: rows.map((row) => row.id) },
          },
          _count: { _all: true },
        })
      : [];
    const pendingById = new Map(
      pending.map((entry) => [entry.targetId, entry._count._all]),
    );

    return {
      data: rows.map((row) => ({
        ...row,
        pendingReports: pendingById.get(row.id) ?? 0,
      })),
      meta: meta(page, limit, total),
    };
  }

  async comments(discussionId: string) {
    const discussion = await this.prisma.discussion.findUnique({
      where: { id: discussionId },
      select: { id: true },
    });
    if (!discussion) {
      throw new NotFoundException('Discussion not found');
    }

    return this.prisma.discussionComment.findMany({
      where: { discussionId },
      select: COMMENT_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  async mentors(query: ListMentorsDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.MentoringProfileWhereInput =
      query.isActive !== undefined ? { isActive: query.isActive } : {};

    const [total, rows] = await Promise.all([
      this.prisma.mentoringProfile.count({ where }),
      this.prisma.mentoringProfile.findMany({
        where,
        select: MENTOR_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return { data: rows, meta: meta(page, limit, total) };
  }

  async setMentorActive(userId: string, isActive: boolean) {
    const profile = await this.prisma.mentoringProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) {
      throw new NotFoundException('Mentor profile not found');
    }
    return this.prisma.mentoringProfile.update({
      where: { userId },
      data: { isActive },
      select: { id: true, userId: true, isActive: true },
    });
  }

  async workspaces(query: ListWorkspacesDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.WorkspaceWhereInput = {
      ...(query.isLocked !== undefined ? { isLocked: query.isLocked } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.workspace.count({ where }),
      this.prisma.workspace.findMany({
        where,
        select: WORKSPACE_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return { data: rows, meta: meta(page, limit, total) };
  }

  // Locks or unlocks messaging; members and message counts stay readable.
  async setWorkspaceLocked(id: string, isLocked: boolean) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }
    return this.prisma.workspace.update({
      where: { id },
      data: { isLocked },
      select: { id: true, name: true, isLocked: true },
    });
  }
}
