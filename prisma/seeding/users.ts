import * as bcrypt from 'bcrypt';
import {
  ADMIN_EMAIL,
  ADMIN_NAME,
  ADMIN_STUDENT_ID,
  BCRYPT_ROUNDS,
  COUNTS,
  PASSWORD,
} from './counts';
import { createPersonFactory } from './people';
import { createRng } from './random';
import { appendLedger, Db } from './ledger';

export interface SeededUser {
  id: string;
  email: string;
  fullName: string;
  studentId: string;
  program: string;
  interest: string[];
  courseCode: string;
}

export interface SeededPeople {
  admin: SeededUser;
  students: SeededUser[];
  all: SeededUser[];
}

export const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000);
export const daysAhead = (days: number) =>
  new Date(Date.now() + days * 86_400_000);

// bcrypt at cost 12 for 51 accounts is ~2 minutes; one hash is enough because
// every seeded account shares the documented password.
export async function loadPasswordHash(): Promise<string> {
  const override = process.env.SEED_PASSWORD_HASH;
  if (override) {
    if (!override.startsWith('$2')) {
      throw new Error('SEED_PASSWORD_HASH must be a bcrypt hash');
    }
    return override;
  }
  return bcrypt.hash(PASSWORD, BCRYPT_ROUNDS);
}

export async function seedUsers(
  db: Db,
  passwordHash: string,
): Promise<SeededPeople> {
  const factory = createPersonFactory(createRng());
  const people = factory.all(COUNTS.students);

  const admin = await db.user.create({
    data: {
      email: ADMIN_EMAIL,
      passwordHash,
      fullName: ADMIN_NAME,
      studentId: ADMIN_STUDENT_ID,
      program: 'Student Hub Administration',
      yearOfStudy: 1,
      bio: 'Platform superadmin account for StudentHub administration and moderation.',
      avatarUrl: `https://i.pravatar.cc/200?u=${encodeURIComponent(ADMIN_EMAIL)}`,
      interest: [],
      role: 'ADMIN',
      isEmailVerified: true,
      // auth.register starts at 0 so the WELCOME row is the only source of 3 points.
      points: 0,
      createdAt: daysAgo(160),
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      studentId: true,
      program: true,
    },
  });

  const created = await db.user.createManyAndReturn({
    data: people.map((person, index) => ({
      email: person.email,
      passwordHash,
      fullName: person.fullName,
      studentId: person.studentId,
      program: person.program,
      yearOfStudy: person.yearOfStudy,
      bio: person.bio,
      avatarUrl: `https://i.pravatar.cc/200?u=${encodeURIComponent(person.avatarSeed)}`,
      interest: person.interests,
      role: 'STUDENT' as const,
      isEmailVerified: true,
      points: 0,
      createdAt: daysAgo(150 - Math.floor((index * 140) / people.length)),
    })),
    select: {
      id: true,
      email: true,
      fullName: true,
      studentId: true,
      program: true,
      interest: true,
    },
  });

  // createManyAndReturn does not preserve input order; re-pair by email so the
  // courseCode carried from the factory stays with its owner.
  const byEmail = new Map(created.map((row) => [row.email, row]));
  const students: SeededUser[] = people.map((person) => {
    const row = byEmail.get(person.email)!;
    return { ...row, courseCode: person.courseCode };
  });

  const adminUser: SeededUser = {
    ...admin,
    interest: [],
    courseCode: 'CSC584',
  };
  const all = [adminUser, ...students];

  await appendLedger(
    db,
    all.map((user, index) => ({
      userId: user.id,
      type: 'WELCOME' as const,
      amount: 3,
      createdAt: new Date(daysAgo(160).getTime() + index),
    })),
  );

  return { admin: adminUser, students, all };
}
