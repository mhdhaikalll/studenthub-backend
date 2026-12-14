import { Prisma, WorkspaceActivityType, WorkspaceRole } from '@prisma/client';
import { COUNTS } from './counts';
import {
  WORKSPACE_MESSAGES,
  WORKSPACE_TEMPLATES,
} from '../seed-data/community';
import type { SeededUser } from './users';
import type { Rng } from './random';
import { Db } from './ledger';

export interface SeededWorkspace {
  id: string;
  ownerId: string;
  name: string;
  tags: string[];
  createdAt: Date;
  memberIds: string[];
}

const MAX_ADMINS = 3;

export async function seedWorkspaces(
  db: Db,
  rng: Rng,
  students: SeededUser[],
): Promise<SeededWorkspace[]> {
  const templates = rng
    .shuffle(WORKSPACE_TEMPLATES)
    .slice(0, COUNTS.workspaces);
  const owners = rng.sample(students, COUNTS.workspaces);

  const workspaces = await db.workspace.createManyAndReturn({
    data: templates.map((template, index) => ({
      ownerId: owners[index].id,
      name: template.name,
      description: template.description,
      courseCode: rng.chance(0.6) ? owners[index].courseCode : null,
      visibility: index % 3 === 2 ? 'PRIVATE' : 'PUBLIC',
      isLocked: index % 5 === 4,
      tags: [template.tag].filter((tag) => tag !== 'career'),
      createdAt: new Date(
        Date.now() - (COUNTS.workspaces - index) * 86_400_000,
      ),
    })),
    select: {
      id: true,
      ownerId: true,
      name: true,
      tags: true,
      createdAt: true,
    },
  });

  const membersByWorkspace = new Map<string, string[]>();
  const membershipRows: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    joinedAt: Date;
  }[] = [];

  workspaces.forEach((workspace, index) => {
    const extra = rng.sample(
      students.filter((student) => student.id !== workspace.ownerId),
      rng.int(4, 18),
    );
    const admins = extra.slice(0, rng.int(1, MAX_ADMINS));
    const adminsSet = new Set(admins.map((member) => member.id));

    // Every student belongs to at least one workspace: the first workspace takes
    // a slice large enough to cover the whole cohort.
    const guaranteed =
      index === 0
        ? students.filter((student) => student.id !== workspace.ownerId)
        : [];

    const unique = new Map<string, SeededUser>();
    for (const member of [...extra, ...guaranteed]) {
      unique.set(member.id, member);
    }

    membershipRows.push({
      workspaceId: workspace.id,
      userId: workspace.ownerId,
      role: WorkspaceRole.OWNER,
      joinedAt: workspace.createdAt,
    });

    let offset = 0;
    for (const member of unique.values()) {
      offset += 1;
      membershipRows.push({
        workspaceId: workspace.id,
        userId: member.id,
        role: adminsSet.has(member.id)
          ? WorkspaceRole.ADMIN
          : WorkspaceRole.MEMBER,
        joinedAt: new Date(workspace.createdAt.getTime() + offset * 3_600_000),
      });
    }

    membersByWorkspace.set(workspace.id, [
      workspace.ownerId,
      ...[...unique.keys()],
    ]);
  });

  await db.workspaceMember.createMany({
    data: membershipRows,
    skipDuplicates: true,
  });

  const activities: {
    workspaceId: string;
    actorId: string;
    type: WorkspaceActivityType;
    metadata: Prisma.InputJsonValue;
    createdAt: Date;
  }[] = [];
  const messages: {
    workspaceId: string;
    senderId: string;
    content: string;
    createdAt: Date;
  }[] = [];

  workspaces.forEach((workspace) => {
    const members = membersByWorkspace.get(workspace.id)!;
    const activityAdmins = membershipRows.filter(
      (row) =>
        row.workspaceId === workspace.id && row.role === WorkspaceRole.ADMIN,
    );

    activities.push({
      workspaceId: workspace.id,
      actorId: workspace.ownerId,
      type: WorkspaceActivityType.WORKSPACE_CREATED,
      metadata: { name: workspace.name, seeded: true },
      createdAt: workspace.createdAt,
    });
    activities.push({
      workspaceId: workspace.id,
      actorId: workspace.ownerId,
      type: WorkspaceActivityType.WORKSPACE_UPDATED,
      metadata: { fields: ['description'], seeded: true },
      createdAt: new Date(workspace.createdAt.getTime() + 2 * 3_600_000),
    });
    for (const admin of activityAdmins) {
      activities.push({
        workspaceId: workspace.id,
        actorId: admin.userId,
        type: WorkspaceActivityType.MEMBER_ADDED,
        metadata: { userId: admin.userId, role: 'ADMIN', seeded: true },
        createdAt: admin.joinedAt,
      });
    }

    const threadLength = rng.int(10, 32);
    let cursor = workspace.createdAt.getTime() + 86_400_000;
    for (let i = 0; i < threadLength; i += 1) {
      cursor += rng.int(5, 240) * 60_000;
      messages.push({
        workspaceId: workspace.id,
        senderId: members[i % members.length],
        content: WORKSPACE_MESSAGES[i % WORKSPACE_MESSAGES.length],
        createdAt: new Date(cursor),
      });
    }
  });

  await db.workspaceActivity.createMany({ data: activities });
  await db.workspaceMessage.createMany({ data: messages });

  return workspaces.map((workspace) => ({
    ...workspace,
    memberIds: membersByWorkspace.get(workspace.id) ?? [],
  }));
}
