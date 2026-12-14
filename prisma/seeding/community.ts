import {
  Prisma,
  ReportReason,
  ReportStatus,
  ReportTargetType,
} from '@prisma/client';
import { COUNTS } from './counts';
import {
  DM_REPLIES,
  DM_STARTERS,
  REPORT_DETAILS,
} from '../seed-data/community';
import type { SeededUser } from './users';
import type { SeededResource } from './resources';
import type { SeededWorkspace } from './workspaces';
import type { SeededDiscussion } from './discussions';
import type { SeededMentoring } from './mentoring';
import type { Rng } from './random';
import { Db } from './ledger';
import { daysAgo } from './users';

// Private 1:1 threads. Distinct pairs only: the API opens one conversation per
// pair, so the seed must not create duplicates either.
export async function seedDirectMessages(
  db: Db,
  rng: Rng,
  students: SeededUser[],
): Promise<void> {
  const seen = new Set<string>();
  const pairs: [SeededUser, SeededUser][] = [];

  for (
    let attempt = 0;
    attempt < 500 && pairs.length < COUNTS.directConversations;
    attempt += 1
  ) {
    const [a, b] = rng.sample(students, 2);
    const key = [a.id, b.id].sort().join(':');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    pairs.push([a, b]);
  }

  for (const [a, b] of pairs) {
    const conversation = await db.directConversation.create({ data: {} });
    await db.directConversationMember.createMany({
      data: [
        { conversationId: conversation.id, userId: a.id },
        { conversationId: conversation.id, userId: b.id },
      ],
    });

    const turns = rng.int(2, 8);
    const startedAt = daysAgo(rng.int(1, 30));
    const messages: Prisma.DirectMessageCreateManyInput[] = Array.from(
      { length: turns },
      (_, index) => {
        const fromA = index % 2 === 0;
        const pool = fromA ? DM_STARTERS : DM_REPLIES;
        return {
          conversationId: conversation.id,
          senderId: fromA ? a.id : b.id,
          content: pool[Math.floor(index / 2) % pool.length],
          createdAt: new Date(startedAt.getTime() + index * 25 * 60_000),
        };
      },
    );
    await db.directMessage.createMany({ data: messages });
  }
}

const REASON_ORDER: ReportReason[] = [
  ReportReason.INAPPROPRIATE_CONTENT,
  ReportReason.SPAM,
  ReportReason.PLAGIARISM,
  ReportReason.ABUSE,
  ReportReason.OTHER,
];

const STATUS_ORDER: ReportStatus[] = [
  ReportStatus.PENDING,
  ReportStatus.PENDING,
  ReportStatus.REVIEWED,
  ReportStatus.DISMISSED,
  ReportStatus.ACTIONED,
];

export async function seedReports(
  db: Db,
  rng: Rng,
  admin: SeededUser,
  input: {
    students: SeededUser[];
    discussions: SeededDiscussion[];
    resources: SeededResource[];
    workspaces: SeededWorkspace[];
    mentoring: SeededMentoring;
  },
): Promise<void> {
  const rows: Prisma.ReportCreateManyInput[] = [];
  const used = new Set<string>();

  const push = (
    row: Omit<Prisma.ReportCreateManyInput, 'details'> & { details: string },
  ) => {
    const key = `${row.reporterId}:${row.targetType}:${row.targetId}`;
    if (used.has(key) || row.reporterId === row.targetUserId) {
      return;
    }
    used.add(key);
    rows.push(row);
  };

  for (let index = 0; index < COUNTS.reports; index += 1) {
    const status = STATUS_ORDER[index % STATUS_ORDER.length];
    const reason = REASON_ORDER[index % REASON_ORDER.length];
    const details = rng.pick(REPORT_DETAILS[reason] ?? REPORT_DETAILS.OTHER);
    const createdAt = daysAgo(rng.int(1, 20));
    const resolved = status !== ReportStatus.PENDING;

    const targetType = [
      ReportTargetType.DISCUSSION,
      ReportTargetType.RESOURCE,
      ReportTargetType.WORKSPACE,
      ReportTargetType.MENTORING,
    ][index % 4];

    if (targetType === ReportTargetType.DISCUSSION) {
      const target = rng.pick(input.discussions);
      const reporter = rng.pick(input.students);
      push({
        reporterId: reporter.id,
        targetType,
        targetId: target.id,
        targetUserId: target.authorId,
        reason,
        details,
        status,
        reviewedById: resolved ? admin.id : null,
        reviewedAt: resolved
          ? new Date(createdAt.getTime() + 6 * 3_600_000)
          : null,
        actionTaken:
          status === ReportStatus.ACTIONED
            ? 'Thread hidden from the feed'
            : null,
        adminNote: resolved
          ? 'Reviewed against the community guidelines.'
          : null,
        createdAt,
      });
    } else if (targetType === ReportTargetType.RESOURCE) {
      const target = rng.pick(input.resources);
      const reporter = rng.pick(input.students);
      push({
        reporterId: reporter.id,
        targetType,
        targetId: target.id,
        targetUserId: target.uploaderId,
        reason,
        details,
        status,
        reviewedById: resolved ? admin.id : null,
        reviewedAt: resolved
          ? new Date(createdAt.getTime() + 6 * 3_600_000)
          : null,
        actionTaken:
          status === ReportStatus.ACTIONED
            ? 'Resource hidden pending re-upload'
            : null,
        adminNote: resolved
          ? 'Checked the source file and the report details.'
          : null,
        createdAt,
      });
    } else if (targetType === ReportTargetType.WORKSPACE) {
      const target = rng.pick(input.workspaces);
      const reporter = rng.pick(input.students);
      push({
        reporterId: reporter.id,
        targetType,
        targetId: target.id,
        targetUserId: target.ownerId,
        reason,
        details,
        status,
        reviewedById: resolved ? admin.id : null,
        reviewedAt: resolved
          ? new Date(createdAt.getTime() + 6 * 3_600_000)
          : null,
        actionTaken:
          status === ReportStatus.ACTIONED ? 'Workspace locked' : null,
        adminNote: resolved ? 'Reviewed the workspace activity log.' : null,
        createdAt,
      });
    } else {
      const target = rng.pick(input.mentoring.workspaces);
      const reporter = rng.pick(input.students);
      push({
        reporterId: reporter.id,
        targetType,
        targetId: target.id,
        targetUserId: target.mentorId,
        reason: reason === ReportReason.SPAM ? ReportReason.NO_SHOW : reason,
        details,
        status,
        reviewedById: resolved ? admin.id : null,
        reviewedAt: resolved
          ? new Date(createdAt.getTime() + 6 * 3_600_000)
          : null,
        actionTaken:
          status === ReportStatus.ACTIONED
            ? 'Mentor profile deactivated'
            : null,
        adminNote: resolved ? 'Followed up with both parties.' : null,
        createdAt,
      });
    }
  }

  await db.report.createMany({ data: rows });

  // reports.service fans one notification to each admin per filing, so the seed
  // creates the same rows; referenceId needs the real ids, hence a second pass.
  const pending = await db.report.findMany({
    where: { status: ReportStatus.PENDING },
    select: { id: true, reason: true, targetType: true, createdAt: true },
  });
  await db.notification.createMany({
    data: pending.map((report) => ({
      userId: admin.id,
      type: 'REPORT' as const,
      title: 'New report needs review',
      message: `A ${report.reason.toLowerCase().replace(/_/g, ' ')} report was filed on a ${report.targetType.toLowerCase()}`,
      referenceId: report.id,
      createdAt: report.createdAt,
    })),
  });
}
