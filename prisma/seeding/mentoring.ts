import {
  MentoringRequestStatus,
  MentoringReviewKind,
  MentoringSessionEventType,
  MentoringSessionMode,
  MentoringSessionStatus,
  MentoringWorkspaceStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { COUNTS } from './counts';
import { AVAILABILITY, MENTOR_LEVELS } from '../seed-data/academics';
import {
  DECLINE_REASONS,
  GOAL_TEMPLATES,
  MENTOR_BIOS,
  REVIEW_COMMENTS_MENTEE,
  REVIEW_COMMENTS_MENTOR,
  SESSION_LOCATIONS_IN_PERSON,
  SESSION_LOCATIONS_ONLINE,
  SESSION_NOTES,
  SESSION_TITLES,
} from '../seed-data/mentoring';
import {
  MAX_MENTEES_LIMIT,
  REQUEST_TTL_DAYS,
} from '../../src/mentoring/mentoring.constants';
import { definitionOf } from '../../src/badges/badges.catalogue';
import { badgeCodesFor } from '../../src/mentoring/mentoring.util';
import { toUtc, addDays, todayKey } from '../../src/mentoring/mentoring.time';
import type { SeededUser } from './users';
import type { Rng } from './random';
import { Db } from './ledger';

export interface SeededMentoring {
  workspaces: {
    id: string;
    mentorId: string;
    menteeId: string;
    requestId: string;
  }[];
}

const DAY_MS = 86_400_000;

const SLOT_SETS = [
  [
    { weekday: 1, startTime: '09:00', endTime: '11:00' },
    { weekday: 3, startTime: '14:00', endTime: '16:00' },
  ],
  [
    { weekday: 2, startTime: '10:00', endTime: '12:00' },
    { weekday: 4, startTime: '15:00', endTime: '17:00' },
  ],
  [
    { weekday: 5, startTime: '09:00', endTime: '12:00' },
    { weekday: 6, startTime: '13:00', endTime: '15:00' },
  ],
];

const at = (daysFromNow: number, time: string) =>
  toUtc(addDays(todayKey(), daysFromNow), time);

export async function seedMentoring(
  db: Db,
  rng: Rng,
  students: SeededUser[],
): Promise<SeededMentoring> {
  const mentors = rng.sample(students, COUNTS.mentors);
  const mentorIds = new Set(mentors.map((mentor) => mentor.id));
  const mentees = rng.sample(
    students.filter((student) => !mentorIds.has(student.id)),
    COUNTS.mentorships,
  );

  await db.mentoringProfile.createMany({
    data: mentors.map((mentor, index) => {
      const created = new Date(
        Date.now() - (COUNTS.mentors - index) * 5 * DAY_MS,
      );
      return {
        userId: mentor.id,
        expertise: mentor.interest
          .map((tag) => tag.replace(/^#/, ''))
          .slice(0, 4),
        description: MENTOR_BIOS[index % MENTOR_BIOS.length],
        availability: AVAILABILITY[index % AVAILABILITY.length],
        level: MENTOR_LEVELS[index % MENTOR_LEVELS.length],
        courseCodes: [mentor.courseCode],
        maxMentees: MAX_MENTEES_LIMIT,
        isActive: true,
        createdAt: created,
      };
    }),
  });

  await db.mentoringSlot.createMany({
    data: mentors.flatMap((mentor, index) =>
      SLOT_SETS[index % SLOT_SETS.length].map((slot) => ({
        ...slot,
        userId: mentor.id,
      })),
    ),
    skipDuplicates: true,
  });

  // Round-robin assignment keeps every mentor under maxMentees (3) and gives
  // every mentee exactly one program, which is the invariant request.create enforces.
  const programs: {
    mentor: SeededUser;
    mentee: SeededUser;
    completed: boolean;
    startedDaysAgo: number;
  }[] = mentees.map((mentee, index) => {
    const mentor = mentors[index % mentors.length];
    const completed = rng.chance(0.35);
    return {
      mentor,
      mentee,
      completed,
      startedDaysAgo: completed ? rng.int(90, 150) : rng.int(10, 60),
    };
  });

  const requestRows = await db.mentoringRequest.createManyAndReturn({
    data: programs.map((program) => {
      const createdAt = new Date(
        Date.now() - (program.startedDaysAgo + 3) * DAY_MS,
      );
      return {
        mentorId: program.mentor.id,
        menteeId: program.mentee.id,
        message: rng.pick([
          `Hi, I am struggling with ${program.mentee.courseCode} and would like some guidance on the tutorials.`,
          `Hello, I would like a mentor for ${program.mentee.interest[0]?.replace('#', '') ?? 'my coursework'}. Could we set up a short session?`,
          `I attended your revision session and found it useful. Would you have space to mentor me this semester?`,
        ]),
        topic: rng.pick(SESSION_TITLES),
        courseCode: program.mentee.courseCode,
        status: program.completed
          ? MentoringRequestStatus.COMPLETED
          : MentoringRequestStatus.ACCEPTED,
        respondedAt: new Date(createdAt.getTime() + rng.int(2, 30) * 3_600_000),
        expiresAt: new Date(createdAt.getTime() + REQUEST_TTL_DAYS * DAY_MS),
        createdAt,
      };
    }),
    select: { id: true, mentorId: true, menteeId: true, createdAt: true },
  });

  const workspaceRows = await db.mentoringWorkspace.createManyAndReturn({
    data: requestRows.map((request, index) => {
      const program = programs[index];
      const startedAt = new Date(request.createdAt.getTime() + DAY_MS);
      return {
        requestId: request.id,
        mentorId: request.mentorId,
        menteeId: request.menteeId,
        status: program.completed
          ? MentoringWorkspaceStatus.COMPLETED
          : MentoringWorkspaceStatus.ACTIVE,
        title: `${program.mentee.courseCode} mentoring with ${program.mentor.fullName.split(' ')[0]}`,
        goalSummary: `Build confidence in ${program.mentee.courseCode} and prepare for the assessments.`,
        startedAt,
        endedAt: program.completed
          ? new Date(Date.now() - rng.int(5, 22) * DAY_MS)
          : null,
        endReason: program.completed ? 'Goals achieved' : null,
      };
    }),
    select: {
      id: true,
      mentorId: true,
      menteeId: true,
      requestId: true,
      startedAt: true,
      status: true,
    },
  });

  const goals: Prisma.MentoringGoalCreateManyInput[] = [];
  const sessions: Prisma.MentoringSessionCreateManyInput[] = [];

  workspaceRows.forEach((workspace, index) => {
    const program = programs[index];
    const goalCount = rng.int(1, 3);
    const chosen = rng.sample(GOAL_TEMPLATES, goalCount);
    chosen.forEach((goal, goalIndex) => {
      const progress = program.completed
        ? goal.target
        : rng.int(0, Math.max(0, goal.target - 1));
      goals.push({
        workspaceId: workspace.id,
        title: goal.title,
        description: `Focus area agreed with the mentor during the first session.`,
        target: goal.target,
        progress,
        isAchieved: progress >= goal.target,
        completedAt:
          progress >= goal.target ? new Date(Date.now() - 7 * DAY_MS) : null,
        createdAt: new Date(workspace.startedAt.getTime() + goalIndex * 60_000),
      });
    });

    const totalSessions = program.completed ? rng.int(2, 4) : rng.int(1, 2);
    for (let s = 0; s < totalSessions; s += 1) {
      const mode = rng.chance(0.6)
        ? MentoringSessionMode.ONLINE
        : MentoringSessionMode.IN_PERSON;
      const completedSession = program.completed || s < totalSessions - 1;
      const scheduledAt = completedSession
        ? new Date(Date.now() - rng.int(3, 45) * DAY_MS)
        : at(rng.int(2, 10), rng.pick(['10:00', '14:00', '20:00']));

      sessions.push({
        workspaceId: workspace.id,
        mentorId: workspace.mentorId,
        menteeId: workspace.menteeId,
        title: `${SESSION_TITLES[s % SESSION_TITLES.length]}`,
        topic: rng.pick(GOAL_TEMPLATES).title,
        scheduledAt,
        durationMinutes: 60,
        mode,
        location:
          mode === MentoringSessionMode.ONLINE
            ? rng.pick(SESSION_LOCATIONS_ONLINE)
            : rng.pick(SESSION_LOCATIONS_IN_PERSON),
        status: completedSession
          ? MentoringSessionStatus.COMPLETED
          : MentoringSessionStatus.SCHEDULED,
        notes: completedSession ? rng.pick(SESSION_NOTES) : null,
        completedAt: completedSession
          ? new Date(scheduledAt.getTime() + 3_600_000)
          : null,
        proposedById: workspace.mentorId,
        createdAt: new Date(scheduledAt.getTime() - 2 * DAY_MS),
      });
    }
  });

  await db.mentoringGoal.createMany({ data: goals });
  const sessionRows = await db.mentoringSession.createManyAndReturn({
    data: sessions,
    select: {
      id: true,
      workspaceId: true,
      mentorId: true,
      menteeId: true,
      status: true,
      scheduledAt: true,
    },
  });

  const events: Prisma.MentoringSessionEventCreateManyInput[] = [];
  sessionRows.forEach((session) => {
    events.push({
      sessionId: session.id,
      workspaceId: session.workspaceId,
      actorId: session.mentorId,
      type: MentoringSessionEventType.PROPOSED,
      toScheduledAt: session.scheduledAt,
      createdAt: new Date(session.scheduledAt.getTime() - 2 * DAY_MS),
    });
    if (session.status === MentoringSessionStatus.COMPLETED) {
      events.push({
        sessionId: session.id,
        workspaceId: session.workspaceId,
        actorId: session.menteeId,
        type: MentoringSessionEventType.CONFIRMED,
        toScheduledAt: session.scheduledAt,
        createdAt: new Date(session.scheduledAt.getTime() - DAY_MS),
      });
      events.push({
        sessionId: session.id,
        workspaceId: session.workspaceId,
        actorId: session.mentorId,
        type: MentoringSessionEventType.COMPLETED,
        createdAt: new Date(session.scheduledAt.getTime() + 3_600_000),
      });
    }
  });
  await db.mentoringSessionEvent.createMany({ data: events });

  // Reviews feed ratingAvg/ratingCount, so the profile aggregates are computed
  // from the review rows instead of being invented numbers.
  const completedSessions = sessionRows.filter(
    (session) => session.status === MentoringSessionStatus.COMPLETED,
  );
  const reviews: Prisma.MentoringReviewCreateManyInput[] = [];
  // A review is unique per (workspaceId, authorId, kind), so at most one session
  // review per mentee per program: the mentee rates the mentor once after their
  // first completed session, and the mentor rates the mentee once on completion.
  const reviewedWorkspaces = new Set<string>();
  completedSessions.forEach((session, index) => {
    if (reviewedWorkspaces.has(session.workspaceId)) {
      return;
    }
    reviewedWorkspaces.add(session.workspaceId);
    reviews.push({
      workspaceId: session.workspaceId,
      sessionId: session.id,
      authorId: session.menteeId,
      targetId: session.mentorId,
      kind: MentoringReviewKind.SESSION,
      rating: 3 + (index % 3),
      comment: REVIEW_COMMENTS_MENTOR[index % REVIEW_COMMENTS_MENTOR.length],
      createdAt: new Date(session.scheduledAt.getTime() + 2 * 3_600_000),
    });
  });
  workspaceRows
    .filter(
      (workspace) => workspace.status === MentoringWorkspaceStatus.COMPLETED,
    )
    .forEach((workspace, index) => {
      reviews.push({
        workspaceId: workspace.id,
        authorId: workspace.menteeId,
        targetId: workspace.mentorId,
        kind: MentoringReviewKind.COMPLETION,
        rating: 4 + (index % 2),
        comment:
          REVIEW_COMMENTS_MENTOR[(index + 2) % REVIEW_COMMENTS_MENTOR.length],
      });
      reviews.push({
        workspaceId: workspace.id,
        authorId: workspace.mentorId,
        targetId: workspace.menteeId,
        kind: MentoringReviewKind.COMPLETION,
        rating: 5,
        comment: REVIEW_COMMENTS_MENTEE[index % REVIEW_COMMENTS_MENTEE.length],
      });
    });
  await db.mentoringReview.createMany({ data: reviews });

  // Aggregates recomputed from the rows just written.
  for (const mentor of mentors) {
    const received = reviews.filter(
      (review) =>
        review.targetId === mentor.id &&
        review.kind === MentoringReviewKind.SESSION,
    );
    const sessionsHeld = completedSessions.filter(
      (session) => session.mentorId === mentor.id,
    ).length;
    const completedMentorships = workspaceRows.filter(
      (workspace) =>
        workspace.mentorId === mentor.id &&
        workspace.status === MentoringWorkspaceStatus.COMPLETED,
    ).length;
    const accepted = requestRows.filter(
      (request) => request.mentorId === mentor.id,
    ).length;
    await db.mentoringProfile.update({
      where: { userId: mentor.id },
      data: {
        ratingAvg: received.length
          ? received.reduce((sum, review) => sum + review.rating, 0) /
            received.length
          : 0,
        ratingCount: received.length,
        sessionsHeld,
        completedMentorships,
        responseCount: accepted,
        responseHoursTotal: accepted * 6,
      },
    });
  }

  // Badges from the real catalogue and the same pure helper the API uses.
  const badges: Prisma.BadgeCreateManyInput[] = [];
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  for (const user of [...mentors, ...mentees]) {
    const profile = await db.mentoringProfile.findUnique({
      where: { userId: user.id },
    });
    const acceptedRequests = requestRows.filter(
      (request) => request.mentorId === user.id,
    ).length;
    const menteeSessions = completedSessions.filter(
      (session) => session.menteeId === user.id,
    ).length;
    const menteePrograms = workspaceRows.filter(
      (workspace) =>
        workspace.menteeId === user.id &&
        workspace.status === MentoringWorkspaceStatus.COMPLETED,
    ).length;
    const goalsAchieved = goals.filter(
      (goal) =>
        goal.isAchieved &&
        workspaceRows.some(
          (w) => w.id === goal.workspaceId && w.menteeId === user.id,
        ),
    ).length;

    const codes = badgeCodesFor({
      acceptedRequests,
      sessionsHeld: profile?.sessionsHeld ?? 0,
      completedMentorships: profile?.completedMentorships ?? 0,
      ratingAvg: profile?.ratingAvg ?? 0,
      ratingCount: profile?.ratingCount ?? 0,
      goalsAchieved,
      menteeSessionsHeld: menteeSessions,
      menteeProgramsCompleted: menteePrograms,
    });

    for (const code of codes) {
      const meta = definitionOf(code)!;
      badges.push({
        userId: user.id,
        code,
        category: 'MENTORING',
        audience: meta.audience,
        label: meta.label,
        description: meta.description,
        awardedAt: new Date(Date.now() - rng.int(1, 30) * DAY_MS),
      });
      notifications.push({
        userId: user.id,
        type: NotificationType.MENTORING_BADGE,
        title: 'Badge earned',
        message: meta.label,
        referenceId: code,
        createdAt: new Date(Date.now() - rng.int(1, 30) * DAY_MS),
      });
    }

    notifications.push({
      userId: user.id,
      type: NotificationType.MENTORING_SESSION,
      title: 'Session scheduled',
      message: 'A mentoring session has been scheduled.',
      referenceId: workspaceRows.find(
        (w) => w.mentorId === user.id || w.menteeId === user.id,
      )?.id,
      isRead: rng.chance(0.5),
      createdAt: new Date(Date.now() - rng.int(1, 20) * DAY_MS),
    });
  }

  await db.badge.createMany({ data: badges, skipDuplicates: true });
  await db.notification.createMany({ data: notifications });

  // A few pending and rejected requests so the mentor inbox has every state.
  const menteeIds = new Set(mentees.map((mentee) => mentee.id));
  const spareStudents = students.filter(
    (student) => !menteeIds.has(student.id) && !mentorIds.has(student.id),
  );
  const extraRequests: Prisma.MentoringRequestCreateManyInput[] = [];
  spareStudents.slice(0, 8).forEach((student, index) => {
    const mentor = mentors[index % mentors.length];
    const rejected = index % 3 === 2;
    const createdAt = new Date(Date.now() - rng.int(1, 5) * DAY_MS);
    extraRequests.push({
      mentorId: mentor.id,
      menteeId: student.id,
      message: `Hi, I would like some help with ${student.courseCode}. Are you available this month?`,
      topic: 'General guidance',
      courseCode: student.courseCode,
      status: rejected
        ? MentoringRequestStatus.REJECTED
        : MentoringRequestStatus.PENDING,
      decisionReason: rejected ? rng.pick(DECLINE_REASONS) : null,
      respondedAt: rejected
        ? new Date(createdAt.getTime() + 5 * 3_600_000)
        : null,
      expiresAt: new Date(Date.now() + REQUEST_TTL_DAYS * DAY_MS),
      createdAt,
    });
  });
  await db.mentoringRequest.createMany({ data: extraRequests });

  return {
    workspaces: workspaceRows.map((workspace) => ({
      id: workspace.id,
      mentorId: workspace.mentorId,
      menteeId: workspace.menteeId,
      requestId: workspace.requestId,
    })),
  };
}
