import { PrismaClient } from '@prisma/client';

// Development helper: counts the rows the seeder is responsible for, so a run
// can be diffed before and after without touching anything else in the DB.
const prisma = new PrismaClient();

const SEEDED_STUDENT = { endsWith: '@student.uitm.edu.my' };
const SEEDED_ADMIN = 'admin001@uitm.edu.my';

async function snapshot() {
  const seededUsers = await prisma.user.findMany({
    where: {
      OR: [{ email: SEEDED_STUDENT }, { email: SEEDED_ADMIN }],
    },
    select: { id: true },
  });
  const ids = seededUsers.map((user) => user.id);

  return {
    users: ids.length,
    resources: await prisma.resource.count({
      where: { uploaderId: { in: ids } },
    }),
    discussions: await prisma.discussion.count({
      where: { authorId: { in: ids } },
    }),
    workspaces: await prisma.workspace.count({
      where: { ownerId: { in: ids } },
    }),
    mentorings: await prisma.mentoringWorkspace.count({
      where: { mentorId: { in: ids } },
    }),
    plannerTasks: await prisma.plannerTask.count({
      where: { userId: { in: ids } },
    }),
    notifications: await prisma.notification.count({
      where: { userId: { in: ids } },
    }),
    pointTransactions: await prisma.pointTransaction.count({
      where: { userId: { in: ids } },
    }),
  };
}

async function main() {
  console.log(JSON.stringify(await snapshot(), null, 2));
}

void main().finally(() => prisma.$disconnect());
