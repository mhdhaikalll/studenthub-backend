import { Prisma, TaskPriority, TaskStatus } from '@prisma/client';
import { COUNTS } from './counts';
import { NOTIFICATION_TEMPLATES } from '../seed-data/content';
import { addDays, todayKey, toUtc } from '../../src/mentoring/mentoring.time';
import type { SeededUser } from './users';
import type { Rng } from './random';
import { Db } from './ledger';

const TASK_IDEAS = [
  { title: 'Submit lab report for CSC584', priority: TaskPriority.HIGH },
  { title: 'Read week notes before lecture', priority: TaskPriority.MEDIUM },
  { title: 'Finish tutorial exercise 4', priority: TaskPriority.MEDIUM },
  { title: 'Group project check-in', priority: TaskPriority.LOW },
  { title: 'Revise past paper for midterm', priority: TaskPriority.HIGH },
  {
    title: 'Upload summary notes for the study group',
    priority: TaskPriority.LOW,
  },
  { title: 'Print the assignment rubric', priority: TaskPriority.LOW },
  { title: 'Book a mentoring session', priority: TaskPriority.MEDIUM },
  { title: 'Reply to the discussion thread', priority: TaskPriority.LOW },
  { title: 'Prepare slides for the presentation', priority: TaskPriority.HIGH },
  { title: 'Back up the project repository', priority: TaskPriority.LOW },
  { title: 'Check the exam timetable', priority: TaskPriority.MEDIUM },
];

const DAY_MS = 86_400_000;

// Reminder sweep accepts deadlines in (now + 13h, now + 15h]
// (planner.service.ts reminderWindow). A deadline in that band on an unreminded
// open task would fire a notification seconds after seeding, so those days are
// pushed to the next day instead.
function klMidnightInDays(days: number): Date {
  return toUtc(addDays(todayKey(), days), '00:00');
}

export async function seedPlanner(
  db: Db,
  rng: Rng,
  users: SeededUser[],
): Promise<void> {
  const now = Date.now();
  const tasks: Prisma.PlannerTaskCreateManyInput[] = [];

  for (const user of users) {
    const count = rng.int(4, 8);
    const ideas = rng.sample(TASK_IDEAS, count);

    ideas.forEach((idea, index) => {
      const roll = rng.next();
      const status =
        roll < 0.35
          ? TaskStatus.TODO
          : roll < 0.65
            ? TaskStatus.IN_PROGRESS
            : TaskStatus.COMPLETED;

      // Overdue, due today, this week, next month and undated, so the agenda and
      // the overdue badge both have data.
      const offsetPool = [-6, -3, -1, 0, 1, 2, 4, 7, 12, 20, null];
      let offset = rng.pick(offsetPool);
      if (offset !== null) {
        const due = klMidnightInDays(offset).getTime();
        if (due > now + 13 * 3_600_000 && due <= now + 15 * 3_600_000) {
          offset += 1;
        }
      }

      const dueDate = offset === null ? null : klMidnightInDays(offset);
      const completedAt =
        status === TaskStatus.COMPLETED
          ? new Date(now - rng.int(1, 10) * DAY_MS)
          : null;

      tasks.push({
        userId: user.id,
        title: idea.title,
        description: rng.chance(0.4)
          ? 'Added from the class announcement. Check the learning portal for the exact requirements.'
          : null,
        dueDate,
        priority: idea.priority,
        status,
        completedAt,
        remindedAt:
          dueDate && status !== TaskStatus.COMPLETED && rng.chance(0.25)
            ? new Date(now - DAY_MS)
            : null,
        createdAt: new Date(now - (count - index + 1) * DAY_MS),
      });
    });
  }

  await db.plannerTask.createMany({ data: tasks });
}

export async function seedNotifications(
  db: Db,
  rng: Rng,
  users: SeededUser[],
): Promise<void> {
  const rows: Prisma.NotificationCreateManyInput[] = [];

  for (const user of users) {
    const count = rng.int(2, 6);
    const templates = rng.sample(NOTIFICATION_TEMPLATES, count);

    templates.forEach((template, index) => {
      rows.push({
        userId: user.id,
        type: template.type,
        title: template.title,
        message: template.message,
        isRead: index % 3 !== 0,
        createdAt: new Date(Date.now() - rng.int(1, 25) * DAY_MS),
      });
    });
  }

  await db.notification.createMany({ data: rows });
  void COUNTS;
}
