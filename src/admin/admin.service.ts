import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  ListDiscussionsDto,
  ListMentorsDto,
  ListUsersDto,
  ListWorkspacesDto,
  UpdateUserDto,
} from './dto/admin.dto';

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
  constructor(private readonly prisma: PrismaService) {}

  health() {
    const memory = process.memoryUsage();
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      memory: {
        rssMb: Math.round(memory.rss / 1024 / 1024),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  async users(query: ListUsersDto) {
    const { page, limit, skip } = paging(query.page, query.limit);
    const where: Prisma.UserWhereInput = {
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
      select: { id: true, role: true },
    });
    if (!target) {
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
