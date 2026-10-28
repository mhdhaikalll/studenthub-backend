import { Injectable, Logger } from '@nestjs/common';
import { WorkspaceRole, WorkspaceVisibility } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

// shortcut: only provisioning and membership exist here; the workspace module
// owns the full REST surface and will replace this file's scope next.
@Injectable()
export class WorkspacesService {
  private readonly logger = new Logger(WorkspacesService.name);

  constructor(private readonly prisma: PrismaService) {}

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

      await tx.workspaceActivity.create({
        data: {
          workspaceId: workspace.id,
          actorId: ownerId,
          type: 'WORKSPACE_CREATED',
          metadata: { name },
        },
      });

      return workspace;
    });
  }

  async addMember(workspaceId: string, userId: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.workspaceMember.createMany({
        data: [{ workspaceId, userId, role: WorkspaceRole.MEMBER }],
        skipDuplicates: true,
      });
      await tx.workspaceActivity.create({
        data: {
          workspaceId,
          actorId,
          type: 'MEMBER_ADDED',
          metadata: { userId },
        },
      });
    });
  }

  async appendMessage(workspaceId: string, senderId: string, content: string) {
    return this.prisma.workspaceMessage.create({
      data: { workspaceId, senderId, content },
    });
  }
}
