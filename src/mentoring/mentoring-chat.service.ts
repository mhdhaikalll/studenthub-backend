import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

@Injectable()
export class MentoringChatService {
  private readonly logger = new Logger(MentoringChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workspaces: WorkspacesService,
  ) {}

  // Best-effort and idempotent: a failure must not roll back the acceptance,
  // and every overview read retries the provision.
  async ensureChat(spaceId: string): Promise<string | null> {
    const space = await this.prisma.mentoringWorkspace.findUnique({
      where: { id: spaceId },
      select: {
        id: true,
        workspaceId: true,
        mentorId: true,
        menteeId: true,
        title: true,
      },
    });
    if (!space) {
      return null;
    }
    if (space.workspaceId) {
      return space.workspaceId;
    }

    try {
      const workspace = await this.workspaces.createPrivate(
        space.mentorId,
        `Mentoring: ${space.title}`,
        'Private mentoring chat',
        [space.menteeId],
      );
      await this.prisma.mentoringWorkspace.update({
        where: { id: space.id },
        data: { workspaceId: workspace.id },
      });
      return workspace.id;
    } catch (error) {
      this.logger.warn(
        `Chat provisioning failed for space ${spaceId}: ${(error as Error).message}`,
      );
      return null;
    }
  }
}
