import { existsSync } from 'fs';
import { join } from 'path';
import {
  ADMIN_EMAIL,
  ADMIN_NAME,
  ADMIN_STUDENT_ID,
  COUNTS,
  SEED_DOMAIN,
} from './counts';
import { uploadRoot } from './resources';
import type { Db } from './ledger';

const DAY_MS = 86_400_000;

export const assert = (condition: boolean, message: string) => {
  if (!condition) {
    throw new Error(`Seed self-check failed: ${message}`);
  }
};

// The seed must be safe to run on a dev database that already holds real test
// accounts, so every assertion is scoped to the seeded cohort rather than the
// whole table.
const seededUserWhere = {
  OR: [{ email: { endsWith: `@${SEED_DOMAIN}` } }, { email: ADMIN_EMAIL }],
};

export async function verify(db: Db): Promise<void> {
  // ---- Identity -----------------------------------------------------------
  const users = await db.user.findMany({
    where: seededUserWhere,
    select: {
      id: true,
      email: true,
      role: true,
      points: true,
      fullName: true,
      studentId: true,
      interest: true,
    },
  });
  assert(
    users.length === COUNTS.admins + COUNTS.students,
    `expected ${COUNTS.admins + COUNTS.students} seeded users, found ${users.length}`,
  );

  const admins = users.filter((user) => user.role === 'ADMIN');
  assert(
    admins.length === COUNTS.admins,
    `expected ${COUNTS.admins} seeded admin(s), found ${admins.length}`,
  );
  const admin = admins.find((user) => user.email === ADMIN_EMAIL);
  assert(!!admin, `admin ${ADMIN_EMAIL} missing`);
  assert(
    admin!.fullName === ADMIN_NAME,
    `admin fullName is ${admin!.fullName}`,
  );
  assert(
    admin!.studentId === ADMIN_STUDENT_ID,
    `admin studentId is ${admin!.studentId}`,
  );

  const students = users.filter((user) => user.role === 'STUDENT');
  assert(
    students.length === COUNTS.students,
    `expected ${COUNTS.students} seeded students, found ${students.length}`,
  );
  const studentEmail = new RegExp(
    `^[a-z0-9.-]+@${SEED_DOMAIN.replace(/\./g, '\\.')}$`,
  );
  assert(
    students.every((user) => studentEmail.test(user.email)),
    'every seeded student email must be @student.uitm.edu.my',
  );
  assert(
    users.every((user) => user.interest.every((tag) => tag.startsWith('#'))),
    'interests must be #prefixed',
  );

  const userIds = users.map((user) => user.id);
  const studentIds = students.map((user) => user.id);

  // ---- Ledger -------------------------------------------------------------
  for (const user of users) {
    const { _sum } = await db.pointTransaction.aggregate({
      where: { userId: user.id },
      _sum: { amount: true },
    });
    assert(
      user.points === (_sum.amount ?? 0),
      `${user.email} points ${user.points} != ledger ${_sum.amount ?? 0}`,
    );
  }

  // ---- Content ------------------------------------------------------------
  const resourceCount = await db.resource.count({
    where: { uploaderId: { in: studentIds } },
  });
  assert(
    resourceCount === COUNTS.resources,
    `expected ${COUNTS.resources} seeded resources, found ${resourceCount}`,
  );

  const resources = await db.resource.findMany({
    where: { uploaderId: { in: studentIds } },
    select: { id: true, fileKey: true, fileType: true, uploaderId: true },
  });
  const root = uploadRoot();
  const missing = resources.filter(
    (resource) => !existsSync(join(root, ...resource.fileKey.split('/'))),
  );
  assert(
    missing.length === 0,
    `${missing.length} resource files missing on disk`,
  );
  assert(
    resources.every((resource) =>
      resource.fileKey.endsWith(`.${resource.fileType}`),
    ),
    'resource fileType must match its key extension',
  );

  const uploadRewards = await db.pointTransaction.count({
    where: { type: 'UPLOAD_REWARD', userId: { in: studentIds } },
  });
  assert(
    uploadRewards === COUNTS.resources,
    `expected ${COUNTS.resources} upload rewards, found ${uploadRewards}`,
  );

  const discussionCount = await db.discussion.count({
    where: { authorId: { in: studentIds } },
  });
  assert(
    discussionCount === COUNTS.discussions,
    `expected ${COUNTS.discussions} seeded discussions, found ${discussionCount}`,
  );

  const discussions = await db.discussion.findMany({
    where: { authorId: { in: studentIds } },
    select: {
      id: true,
      score: true,
      commentCount: true,
      _count: { select: { comments: true } },
    },
  });
  assert(
    discussions.every(
      (discussion) => discussion.commentCount === discussion._count.comments,
    ),
    'discussion commentCount must equal its comment rows',
  );
  assert(
    discussions.every((discussion) => discussion.commentCount >= 1),
    'every discussion needs a comment',
  );

  const votes = await db.discussionVote.groupBy({
    by: ['discussionId'],
    _sum: { value: true },
    where: {
      discussionId: { in: discussions.map((discussion) => discussion.id) },
    },
  });
  const scoreOf = new Map(
    votes.map((row) => [row.discussionId, row._sum.value ?? 0]),
  );
  assert(
    discussions.every(
      (discussion) => discussion.score === (scoreOf.get(discussion.id) ?? 0),
    ),
    'discussion score must equal the sum of its votes',
  );

  // ---- Workspaces ---------------------------------------------------------
  const workspaces = await db.workspace.findMany({
    where: { ownerId: { in: studentIds } },
    select: {
      id: true,
      ownerId: true,
      members: { select: { userId: true, role: true } },
      _count: { select: { messages: true } },
    },
  });
  assert(
    workspaces.length === COUNTS.workspaces,
    `expected ${COUNTS.workspaces} seeded workspaces, found ${workspaces.length}`,
  );
  for (const workspace of workspaces) {
    assert(
      workspace.members.filter((member) => member.role === 'OWNER').length ===
        1,
      `workspace ${workspace.id} must have exactly one owner`,
    );
    assert(
      workspace.members.some((member) => member.userId === workspace.ownerId),
      `workspace ${workspace.id} owner must be a member`,
    );
    assert(
      workspace.members.filter((member) => member.role === 'ADMIN').length >= 1,
      `workspace ${workspace.id} needs at least one admin`,
    );
    assert(
      workspace._count.messages > 0,
      `workspace ${workspace.id} needs chat messages`,
    );
  }

  const distinctMembers = await db.workspaceMember.findMany({
    where: { userId: { in: studentIds } },
    select: { userId: true },
    distinct: ['userId'],
  });
  assert(
    distinctMembers.length === COUNTS.students,
    `every student must belong to a workspace (${distinctMembers.length}/${COUNTS.students})`,
  );

  const workspaceIds = workspaces.map((workspace) => workspace.id);
  const messages = await db.workspaceMessage.findMany({
    where: { workspaceId: { in: workspaceIds } },
    select: { workspaceId: true, senderId: true },
  });
  const memberSets = new Map<string, Set<string>>();
  for (const row of await db.workspaceMember.findMany({
    where: { workspaceId: { in: workspaceIds } },
    select: { workspaceId: true, userId: true },
  })) {
    if (!memberSets.has(row.workspaceId)) {
      memberSets.set(row.workspaceId, new Set());
    }
    memberSets.get(row.workspaceId)!.add(row.userId);
  }
  assert(
    messages.every((message) =>
      memberSets.get(message.workspaceId)?.has(message.senderId),
    ),
    'every workspace message sender must be a member',
  );

  // ---- Mentoring ----------------------------------------------------------
  const mentoring = await db.mentoringWorkspace.findMany({
    where: { mentorId: { in: studentIds } },
    select: {
      id: true,
      mentorId: true,
      menteeId: true,
      status: true,
      requestId: true,
      _count: { select: { goals: true, sessions: true } },
      mentor: {
        select: { mentoringProfile: { select: { maxMentees: true } } },
      },
    },
  });
  assert(
    mentoring.length === COUNTS.mentorships,
    `expected ${COUNTS.mentorships} seeded mentoring programs, found ${mentoring.length}`,
  );
  assert(
    new Set(mentoring.map((row) => row.requestId)).size === mentoring.length,
    'each mentoring program needs its own request',
  );

  const activePerMentee = new Map<string, number>();
  const activePerMentor = new Map<string, number>();
  for (const row of mentoring) {
    assert(
      row._count.goals >= 1 && row._count.sessions >= 1,
      `program ${row.id} needs a goal and a session`,
    );
    if (row.status === 'ACTIVE') {
      activePerMentee.set(
        row.menteeId,
        (activePerMentee.get(row.menteeId) ?? 0) + 1,
      );
      activePerMentor.set(
        row.mentorId,
        (activePerMentor.get(row.mentorId) ?? 0) + 1,
      );
    }
  }
  assert(
    [...activePerMentee.values()].every((count) => count === 1),
    'a mentee may only have one active program',
  );
  for (const [mentorId, count] of activePerMentor) {
    const maxMentees =
      mentoring.find((row) => row.mentorId === mentorId)?.mentor
        .mentoringProfile?.maxMentees ?? 3;
    assert(
      count <= maxMentees,
      `mentor ${mentorId} exceeds maxMentees (${count}/${maxMentees})`,
    );
  }

  const sessions = await db.mentoringSession.findMany({
    where: { mentorId: { in: studentIds } },
    select: {
      id: true,
      status: true,
      scheduledAt: true,
      completedAt: true,
      _count: { select: { events: true } },
    },
  });
  const now = new Date();
  assert(
    sessions
      .filter((session) => session.status === 'PROPOSED')
      .every((session) => session.scheduledAt > now),
    'proposed sessions must be in the future',
  );
  assert(
    sessions
      .filter((session) => session.status === 'COMPLETED')
      .every((session) => !!session.completedAt && session._count.events >= 2),
    'completed sessions need completedAt and an event trail',
  );

  const profiles = await db.mentoringProfile.findMany({
    where: { userId: { in: studentIds } },
    select: {
      userId: true,
      ratingAvg: true,
      ratingCount: true,
      sessionsHeld: true,
    },
  });
  for (const profile of profiles) {
    const reviews = await db.mentoringReview.findMany({
      where: { targetId: profile.userId, kind: 'SESSION' },
      select: { rating: true },
    });
    assert(
      profile.ratingCount === reviews.length,
      `profile ${profile.userId} ratingCount mismatch`,
    );
    if (reviews.length) {
      const avg =
        reviews.reduce((sum, review) => sum + review.rating, 0) /
        reviews.length;
      assert(
        Math.abs(profile.ratingAvg - avg) < 0.001,
        `profile ${profile.userId} ratingAvg mismatch`,
      );
    }
    const held = await db.mentoringSession.count({
      where: { mentorId: profile.userId, status: 'COMPLETED' },
    });
    assert(
      profile.sessionsHeld === held,
      `profile ${profile.userId} sessionsHeld mismatch`,
    );
  }

  const badges = await db.badge.findMany({
    where: { userId: { in: studentIds }, category: 'MENTORING' },
    select: { code: true },
  });
  assert(badges.length > 0, 'at least one badge should be awarded');
  const catalogue = new Set([
    'MENTOR_FIRST_MENTEE',
    'MENTOR_TEN_SESSIONS',
    'MENTOR_FIVE_COMPLETED',
    'MENTOR_TOP_RATED',
    'MENTEE_GOAL_ACHIEVED',
    'MENTEE_CONSISTENT_LEARNER',
    'MENTEE_FIRST_PROGRAM',
  ]);
  assert(
    badges.every((badge) => catalogue.has(badge.code)),
    'badge code not in catalogue',
  );

  // ---- Productivity + messaging -------------------------------------------
  const plannerCounts = await db.plannerTask.groupBy({
    by: ['userId'],
    _count: { _all: true },
    where: { userId: { in: userIds } },
  });
  assert(
    plannerCounts.length === users.length,
    'every seeded user needs planner tasks',
  );
  assert(
    plannerCounts.every((row) => row._count._all >= 3),
    'every seeded user needs at least 3 planner tasks',
  );

  const tasks = await db.plannerTask.findMany({
    where: { userId: { in: userIds } },
    select: {
      dueDate: true,
      status: true,
      completedAt: true,
      remindedAt: true,
    },
  });
  const klMidnight = 8 * 3_600_000;
  assert(
    tasks
      .filter((task) => task.dueDate)
      .every((task) => (task.dueDate!.getTime() + klMidnight) % DAY_MS === 0),
    'planner dueDate must be Asia/Kuala_Lumpur midnight',
  );
  assert(
    tasks.every(
      (task) => (task.status === 'COMPLETED') === (task.completedAt !== null),
    ),
    'completedAt is set if and only if the task is completed',
  );

  const windowStart = now.getTime() + 13 * 3_600_000;
  const windowEnd = now.getTime() + 15 * 3_600_000;
  assert(
    tasks.every(
      (task) =>
        !task.dueDate ||
        task.status === 'COMPLETED' ||
        task.remindedAt !== null ||
        task.dueDate.getTime() <= windowStart ||
        task.dueDate.getTime() > windowEnd,
    ),
    'an unreminded open task sits inside the reminder window',
  );

  const notificationCounts = await db.notification.groupBy({
    by: ['userId'],
    _count: { _all: true },
    where: { userId: { in: userIds } },
  });
  assert(
    notificationCounts.length === users.length,
    'every seeded user needs notifications',
  );
  assert(
    notificationCounts.every((row) => row._count._all >= 2),
    'every seeded user needs at least 2 notifications',
  );

  const seededConversations = await db.directConversationMember.findMany({
    where: { userId: { in: userIds } },
    select: { conversationId: true },
    distinct: ['conversationId'],
  });
  assert(
    seededConversations.length === COUNTS.directConversations,
    `expected ${COUNTS.directConversations} conversations, found ${seededConversations.length}`,
  );
  const conversations = await db.directConversation.findMany({
    where: { id: { in: seededConversations.map((row) => row.conversationId) } },
    select: { id: true, _count: { select: { members: true, messages: true } } },
  });
  assert(
    conversations.every(
      (conversation) =>
        conversation._count.members === 2 && conversation._count.messages >= 2,
    ),
    'each conversation needs two members and at least two messages',
  );

  // ---- Reports ------------------------------------------------------------
  const reports = await db.report.findMany({
    where: { reporterId: { in: userIds } },
    select: {
      reporterId: true,
      targetUserId: true,
      status: true,
      reviewedById: true,
      reviewedAt: true,
      actionTaken: true,
    },
  });
  assert(
    reports.length === COUNTS.reports,
    `expected ${COUNTS.reports} seeded reports, found ${reports.length}`,
  );
  assert(
    reports.every((report) => report.reporterId !== report.targetUserId),
    'a user cannot report their own content',
  );
  assert(
    reports
      .filter((report) => report.status !== 'PENDING')
      .every(
        (report) => report.reviewedById === admin!.id && !!report.reviewedAt,
      ),
    'resolved reports must carry a reviewer and timestamp',
  );
  assert(
    reports
      .filter((report) => report.status === 'ACTIONED')
      .every((report) => !!report.actionTaken),
    'actioned reports must record the action taken',
  );
}
