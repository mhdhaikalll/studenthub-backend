import '../src/env';

import { PrismaClient } from '@prisma/client';

// Development helper: removes every row the seeder writes. Only rows owned by
// seeded accounts are touched; anything created through the API by a real
// account has no @student.uitm.edu.my author and therefore survives.
const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to clear a production database');
  }

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { endsWith: '@student.uitm.edu.my' } },
        { email: 'admin001@uitm.edu.my' },
      ],
    },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  if (!ids.length) {
    console.log('No seeded accounts found.');
    return;
  }

  const conversations = await prisma.directConversationMember.findMany({
    where: { userId: { in: ids } },
    select: { conversationId: true },
  });
  const conversationIds = [
    ...new Set(conversations.map((row) => row.conversationId)),
  ];

  // Rows without an FK back to User.
  await prisma.mentoringResourceLink.deleteMany({
    where: { addedById: { in: ids } },
  });
  await prisma.directConversation.deleteMany({
    where: { id: { in: conversationIds } },
  });

  // Deleting the users cascades every owned row.
  const { count } = await prisma.user.deleteMany({
    where: { id: { in: ids } },
  });
  console.log(`Removed ${count} seeded users and their rows.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
