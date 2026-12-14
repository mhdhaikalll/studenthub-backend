import '../src/env';

import { Prisma, PrismaClient } from '@prisma/client';
import { runSeed } from './seeding';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database');
  }

  await runSeed(prisma, { dry: process.argv.includes('--dry') });
}

main()
  .catch((error) => {
    // A unique-constraint failure means the database is not empty. Say which
    // fields collided instead of dumping a Prisma object nobody can read.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      console.error(
        'Seed aborted: a unique constraint was hit, so the database already has matching rows.',
      );
      console.error(
        'The seeder never deletes data. Clear the seeded rows first, then run it again.',
      );
      console.error(error.meta ?? '');
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
