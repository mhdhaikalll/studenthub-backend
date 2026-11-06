import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  WorkspaceActivityType,
  WorkspaceRole,
  WorkspaceVisibility,
} from '@prisma/client';
import { normalizeContentTags, normalizeTag } from '../common/tags';
import { NotificationsService } from '../notifications/notifications.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { CANDIDATE_TAG_LIMIT } from '../personalization/personalization.constants';
import {
  affinityKeys,
  personalizedFeed,
} from '../personalization/personalized-feed';
import { PrismaService } from '../prisma/prisma.service';
import {
  AddMemberDto,
  CreateWorkspaceDto,
  ListMessagesDto,
  ListWorkspacesDto,
  SendMessageDto,
  TransferOwnershipDto,
  UpdateMemberDto,
  UpdateWorkspaceDto,
} from './dto/workspace.dto';
import {
  MAX_ADMINS,
  MAX_MEMBERS,
  canActOn,
  canAddMembers,
  canDelete,
  canGrantAdmin,
  canUpdate,
  decodeCursor,
  encodeCursor,
} from './workspace.policy';

const CARD_SELECT = {
  id: true,
  ownerId: true,
  name: true,
  description: true,
  courseCode: true,
  visibility: true,
  isLocked: true,
  tags: true,
  createdAt: true,
  updatedAt: true,
  owner: { select: { id: true, fullName: true, avatarUrl: true } },
  _count: { select: { members: true, messages: true } },
} satisfies Prisma.WorkspaceSelect;

type Card = Prisma.WorkspaceGetPayload<{ select: typeof CARD_SELECT }>;

type ScoredCard = Card & { matchScore?: number };

const MEMBER_SELECT = {
  id: true,
  userId: true,
  role: true,
  joinedAt: true,
  user: {
    select: { id: true, fullName: true, avatarUrl: true, studentId: true },
  },
} satisfies Prisma.WorkspaceMemberSelect;

export interface WorkspaceBroadcaster {
  message(workspaceId: string, message: unknown): void;
  memberRemoved(workspaceId: string, userId: string): void;
}

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personalization: PersonalizationService,
    private readonly notifications: NotificationsService,
  ) {}

  // Set by the gateway so REST writes broadcast to socket clients too.
  private broadcaster: WorkspaceBroadcaster | null = null;

  setBroadcaster(broadcaster: WorkspaceBroadcaster) {
    this.broadcaster = broadcaster;
  }

  async create(ownerId: string, dto: CreateWorkspaceDto) {
    const workspace = await this.prisma.$transaction(async (tx) => {
      const created = await tx.workspace.create({
        data: {
          ownerId,
          name: dto.name,
          description: dto.description,
          courseCode: dto.courseCode || null,
          visibility: dto.visibility ?? WorkspaceVisibility.PUBLIC,
          tags: dto.tags ? normalizeContentTags(dto.tags) : [],
          members: { create: [{ userId: ownerId, role: WorkspaceRole.OWNER }] },
        },
        select: CARD_SELECT,
      });

      await this.log(tx, created.id, ownerId, 'WORKSPACE_CREATED', {
        name: created.name,
      });
      return created;
    });

    return this.project([workspace], ownerId).then((rows) => rows[0]);
  }

  // Used by the mentoring module; keeps the same transactional invariant.
  async createPrivate(
    ownerId: string,
    name: string,
    description: string,
    memberIds: string[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          ownerId,
          name,
          description,
          visibility: WorkspaceVisibility.PRIVATE,
          members: {
            create: [
              { userId: ownerId, role: WorkspaceRole.OWNER },
              ...memberIds.map((userId) => ({
                userId,
                role: WorkspaceRole.MEMBER,
              })),
            ],
          },
        },
      });
      await this.log(tx, workspace.id, ownerId, 'WORKSPACE_CREATED', { name });
      return workspace;
    });
  }

  async list(userId: string, query: ListWorkspacesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.listWhere(userId, query);
    const sort = query.sort ?? 'relevance';

    if (sort === 'relevance') {
      const affinity = await this.personalization.affinityFor(userId);
      if (affinity.size) {
        const tags = affinityKeys(affinity, CANDIDATE_TAG_LIMIT);
        // Same where, so a private workspace of another user never enters the window.
        const { items, meta } = await personalizedFeed({
          personalization: this.personalization,
          affinity,
          page,
          limit,
          sources: {
            total: () => this.prisma.workspace.count({ where }),
            matched: (take) =>
              this.prisma.workspace.findMany({
                where: { AND: [where, { tags: { hasSome: tags } }] },
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            recent: (take, excludeIds) =>
              this.prisma.workspace.findMany({
                where: excludeIds.length
                  ? { AND: [where, { id: { notIn: excludeIds } }] }
                  : where,
                select: CARD_SELECT,
                orderBy: { createdAt: 'desc' },
                take,
              }),
            engagement: (item) => item._count.messages,
          },
        });
        return { data: await this.project(items, userId), meta };
      }
    }

    const orderBy: Prisma.WorkspaceOrderByWithRelationInput[] =
      sort === 'active'
        ? [
            { messages: { _count: 'desc' } },
            { createdAt: 'desc' },
            { id: 'asc' },
          ]
        : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, rows] = await Promise.all([
      this.prisma.workspace.count({ where }),
      this.prisma.workspace.findMany({
        where,
        select: CARD_SELECT,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: await this.project(rows, userId),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        personalized: false,
        candidateWindow: 0,
      },
    };
  }

  // 404 for a private workspace the caller cannot see, so existence is not disclosed.
  async detail(id: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id },
      select: {
        ...CARD_SELECT,
        members: {
          select: MEMBER_SELECT,
          orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
        },
      },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const role = workspace.members.find(
      (member) => member.userId === userId,
    )?.role;
    if (!role && workspace.visibility === WorkspaceVisibility.PRIVATE) {
      throw new NotFoundException('Workspace not found');
    }

    return {
      ...workspace,
      // The roster carries student IDs, so non-members get an empty list.
      members: role ? workspace.members : [],
      viewerRole: role ?? null,
    };
  }

  async update(id: string, userId: string, dto: UpdateWorkspaceDto) {
    const { role } = await this.requireMembership(id, userId);
    if (!canUpdate(role)) {
      throw new ForbiddenException(
        'Only an owner or admin can update the workspace',
      );
    }

    const changed = Object.keys(dto).filter(
      (key) => (dto as Record<string, unknown>)[key] !== undefined,
    );

    const workspace = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.workspace.update({
        where: { id },
        data: {
          ...dto,
          ...(dto.courseCode !== undefined
            ? { courseCode: dto.courseCode || null }
            : {}),
          ...(dto.tags ? { tags: normalizeContentTags(dto.tags) } : {}),
        },
        select: CARD_SELECT,
      });
      await this.log(tx, id, userId, 'WORKSPACE_UPDATED', { fields: changed });
      return updated;
    });

    return this.project([workspace], userId).then((rows) => rows[0]);
  }

  async remove(id: string, userId: string) {
    const { role } = await this.requireMembership(id, userId);
    if (!canDelete(role)) {
      throw new ForbiddenException('Only the owner can delete the workspace');
    }
    await this.prisma.workspace.delete({ where: { id } });
  }

  // Idempotent; a concurrent double join is absorbed by the unique constraint.
  async join(id: string, userId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id },
      select: { id: true, visibility: true, isLocked: true },
    });
    if (!workspace || workspace.visibility === WorkspaceVisibility.PRIVATE) {
      throw new NotFoundException('Workspace not found');
    }
    if (workspace.isLocked) {
      throw new ForbiddenException('Workspace is locked');
    }

    const existing = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId } },
      select: { id: true },
    });
    if (!existing) {
      const members = await this.prisma.workspaceMember.count({
        where: { workspaceId: id },
      });
      if (members >= MAX_MEMBERS) {
        throw new BadRequestException('Workspace is full');
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.workspaceMember.createMany({
          data: [{ workspaceId: id, userId, role: WorkspaceRole.MEMBER }],
          skipDuplicates: true,
        });
        await this.log(tx, id, userId, 'MEMBER_JOINED', { userId });
      });

      // A new membership is an affinity signal.
      await this.personalization.invalidate(userId);
    }

    return this.detail(id, userId);
  }

  async addMember(id: string, userId: string, dto: AddMemberDto) {
    const { role } = await this.requireMembership(id, userId);
    if (!canAddMembers(role)) {
      throw new ForbiddenException('Only an owner or admin can add members');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: dto.userId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException('User not found');
    }

    const already = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId: dto.userId } },
      select: { id: true },
    });
    if (already) {
      throw new ConflictException('User is already a member');
    }

    const members = await this.prisma.workspaceMember.count({
      where: { workspaceId: id },
    });
    if (members >= MAX_MEMBERS) {
      throw new BadRequestException('Workspace is full');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.create({
        data: {
          workspaceId: id,
          userId: dto.userId,
          role: WorkspaceRole.MEMBER,
        },
      });
      await this.log(tx, id, userId, 'MEMBER_ADDED', { userId: dto.userId });
    });

    await this.notifications.create({
      userId: dto.userId,
      type: NotificationType.WORKSPACE_INVITATION,
      title: 'Added to a workspace',
      message: 'You were added to a collaboration workspace',
      referenceId: id,
    });

    return this.members(id, userId);
  }

  async members(id: string, userId: string) {
    await this.requireMembership(id, userId);
    return this.prisma.workspaceMember.findMany({
      where: { workspaceId: id },
      select: MEMBER_SELECT,
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });
  }

  async changeRole(
    id: string,
    actorId: string,
    targetId: string,
    dto: UpdateMemberDto,
  ) {
    const actor = await this.requireMembership(id, actorId);
    if (!canGrantAdmin(actor.role)) {
      throw new ForbiddenException('Only the owner can change roles');
    }

    const target = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId: targetId } },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Member not found');
    }
    if (!canActOn(actor.role, target.role)) {
      throw new ForbiddenException('You cannot change the owner’s role');
    }

    if (dto.role === WorkspaceRole.ADMIN) {
      const admins = await this.prisma.workspaceMember.count({
        where: { workspaceId: id, role: WorkspaceRole.ADMIN },
      });
      if (admins >= MAX_ADMINS) {
        throw new BadRequestException(
          `At most ${MAX_ADMINS} admins are allowed`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId: id, userId: targetId } },
        data: { role: dto.role },
      });
      await this.log(tx, id, actorId, 'ROLE_CHANGED', {
        userId: targetId,
        role: dto.role,
      });
    });

    return this.members(id, actorId);
  }

  // Self-leave is always allowed; removing someone else needs strictly higher rank.
  async removeMember(id: string, actorId: string, targetId: string) {
    const actor = await this.requireMembership(id, actorId);
    const target = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId: targetId } },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Member not found');
    }

    if (target.role === WorkspaceRole.OWNER) {
      throw new ForbiddenException(
        'The owner cannot leave; transfer ownership or delete',
      );
    }
    if (actorId !== targetId && !canActOn(actor.role, target.role)) {
      throw new ForbiddenException('You cannot remove this member');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.delete({
        where: { workspaceId_userId: { workspaceId: id, userId: targetId } },
      });
      await this.log(
        tx,
        id,
        actorId,
        actorId === targetId ? 'MEMBER_LEFT' : 'MEMBER_REMOVED',
        {
          userId: targetId,
        },
      );
    });

    // Revoked access must not linger until the socket disconnects.
    this.broadcaster?.memberRemoved(id, targetId);
  }

  async transferOwnership(
    id: string,
    ownerId: string,
    dto: TransferOwnershipDto,
  ) {
    const actor = await this.requireMembership(id, ownerId);
    if (!canDelete(actor.role)) {
      throw new ForbiddenException('Only the owner can transfer ownership');
    }
    if (dto.userId === ownerId) {
      throw new BadRequestException('You already own this workspace');
    }

    const target = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId: dto.userId } },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Member not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workspace.update({
        where: { id },
        data: { ownerId: dto.userId },
      });
      await tx.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId: id, userId: dto.userId } },
        data: { role: WorkspaceRole.OWNER },
      });
      await tx.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId: id, userId: ownerId } },
        data: { role: WorkspaceRole.ADMIN },
      });
      await this.log(tx, id, ownerId, 'OWNERSHIP_TRANSFERRED', {
        from: ownerId,
        to: dto.userId,
      });
    });

    await this.notifications.create({
      userId: dto.userId,
      type: NotificationType.WORKSPACE_ACTIVITY,
      title: 'You now own a workspace',
      message: 'Ownership of a workspace was transferred to you',
      referenceId: id,
    });
  }

  async activity(id: string, userId: string, page = 1, limit = 20) {
    await this.requireMembership(id, userId);

    const [total, rows] = await Promise.all([
      this.prisma.workspaceActivity.count({ where: { workspaceId: id } }),
      this.prisma.workspaceActivity.findMany({
        where: { workspaceId: id },
        select: {
          id: true,
          type: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  // Cursor pagination on (createdAt, id): an offset would skip or duplicate rows.
  async messages(id: string, userId: string, query: ListMessagesDto) {
    await this.requireMembership(id, userId);

    const limit = query.limit ?? 30;
    const order = query.order ?? 'desc';

    let cursor: { createdAt: Date; id: string } | null = null;
    if (query.cursor) {
      cursor = decodeCursor(query.cursor);
      if (!cursor) {
        throw new BadRequestException('Invalid cursor');
      }
    }

    const rows = await this.prisma.workspaceMessage.findMany({
      where: {
        workspaceId: id,
        ...(cursor
          ? order === 'desc'
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {
                OR: [
                  { createdAt: { gt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { gt: cursor.id } },
                ],
              }
          : {}),
      },
      select: {
        id: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        sender: { select: { id: true, fullName: true, avatarUrl: true } },
      },
      orderBy: [{ createdAt: order }, { id: order }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page.at(-1);

    return {
      data: page,
      meta: {
        limit,
        nextCursor:
          hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
        hasMore,
      },
    };
  }

  // The single write path shared by REST and the socket gateway.
  async createMessage(id: string, senderId: string, dto: SendMessageDto) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id },
      select: { isLocked: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    // Non-members get 404, not 403, so private ids cannot be probed.
    await this.requireMembership(id, senderId);
    if (workspace.isLocked) {
      throw new ForbiddenException('Workspace is locked');
    }

    const content = dto.content.trim();
    if (!content.length || content.length > 4000) {
      throw new BadRequestException('Message must be 1..4000 characters');
    }

    const message = await this.prisma.workspaceMessage.create({
      data: { workspaceId: id, senderId, content },
      select: {
        id: true,
        content: true,
        createdAt: true,
        updatedAt: true,
        sender: { select: { id: true, fullName: true, avatarUrl: true } },
      },
    });

    this.broadcaster?.message(id, message);
    return message;
  }

  async isMember(workspaceId: string, userId: string): Promise<boolean> {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { id: true },
    });
    return !!member;
  }

  private listWhere(
    userId: string,
    query: ListWorkspacesDto,
  ): Prisma.WorkspaceWhereInput {
    const where: Prisma.WorkspaceWhereInput = {};

    if (query.visibility) {
      where.visibility = query.visibility;
    }
    if (query.courseCode) {
      where.courseCode = query.courseCode;
    }
    if (query.search) {
      const term = query.search;
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }
    if (query.tag) {
      const slug = normalizeTag(query.tag);
      if (!slug) {
        throw new BadRequestException('Invalid tag');
      }
      where.tags = { has: slug };
    }

    const scope = query.scope ?? 'all';
    if (scope === 'member') {
      where.members = { some: { userId } };
    } else if (scope === 'owned') {
      where.ownerId = userId;
    } else {
      // Visibility is enforced here, in SQL: only PUBLIC plus own memberships.
      const visibilityFilter: Prisma.WorkspaceWhereInput = {
        OR: [
          { visibility: WorkspaceVisibility.PUBLIC },
          { members: { some: { userId } } },
        ],
      };
      where.AND = [
        ...(Array.isArray(where.AND)
          ? where.AND
          : where.AND
            ? [where.AND]
            : []),
        visibilityFilter,
      ];
    }

    return where;
  }

  private async project(
    rows: ScoredCard[],
    userId: string,
  ): Promise<
    (ScoredCard & {
      viewerRole: WorkspaceRole | null;
      viewerIsMember: boolean;
    })[]
  > {
    if (!rows.length) {
      return [];
    }

    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId, workspaceId: { in: rows.map((row) => row.id) } },
      select: { workspaceId: true, role: true },
    });
    const roles = new Map(
      memberships.map((row) => [row.workspaceId, row.role]),
    );

    return rows.map((row) => ({
      ...row,
      viewerRole: roles.get(row.id) ?? null,
      viewerIsMember: roles.has(row.id),
    }));
  }

  private async requireMembership(id: string, userId: string) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId } },
      select: { role: true },
    });
    if (!member) {
      throw new NotFoundException('Workspace not found');
    }
    return member;
  }

  private async log(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    actorId: string,
    type: WorkspaceActivityType,
    metadata: Prisma.InputJsonValue,
  ) {
    await tx.workspaceActivity.create({
      data: { workspaceId, actorId, type, metadata },
    });
  }
}
