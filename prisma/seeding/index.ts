import { PrismaClient } from '@prisma/client';
import { COUNTS, PASSWORD } from './counts';
import { createRng, randomSeed } from './random';
import { loadPasswordHash, seedUsers } from './users';
import { rebuildBalances } from './ledger';
import { seedResources } from './resources';
import { seedDiscussions } from './discussions';
import { seedLibraryActivity } from './library';
import { seedWorkspaces } from './workspaces';
import { seedMentoring } from './mentoring';
import { seedDirectMessages, seedReports } from './community';
import { seedNotifications, seedPlanner } from './productivity';
import { verify } from './verify';
import { seedContentBadges } from './badges';

export interface RunOptions {
  dry?: boolean;
}

function printPlan(seed: number) {
  console.log('Seed plan');
  console.log(`  random seed   ${seed}`);
  console.log(
    `  admins        ${COUNTS.admins} (Admin001, studentId 0000000001)`,
  );
  console.log(`  students      ${COUNTS.students} @student.uitm.edu.my`);
  console.log(
    `  resources     ${COUNTS.resources} (real files under UPLOAD_DIR)`,
  );
  console.log(
    `  discussions   ${COUNTS.discussions} (with comments and votes)`,
  );
  console.log(`  workspaces    ${COUNTS.workspaces} (members, activity, chat)`);
  console.log(`  mentors       ${COUNTS.mentors} profiles`);
  console.log(
    `  mentorships   ${COUNTS.mentorships} programs (requests, sessions, goals, reviews, badges)`,
  );
  console.log(`  conversations ${COUNTS.directConversations} direct threads`);
  console.log(`  reports       ${COUNTS.reports}`);
  console.log(
    '  per user      planner tasks, notifications, ledger, bookmarks, downloads',
  );
}

export async function runSeed(
  prisma: PrismaClient,
  options: RunOptions = {},
): Promise<void> {
  const seed = randomSeed();
  printPlan(seed);

  if (options.dry) {
    console.log('\nDry run: nothing was written.');
    return;
  }

  const started = Date.now();
  const rng = createRng(seed);

  const passwordHash = await loadPasswordHash();
  const people = await seedUsers(prisma, passwordHash);
  console.log(`  created ${people.all.length} users`);

  const resources = await seedResources(prisma, rng, people.students);
  console.log(`  created ${resources.length} resources`);

  const discussions = await seedDiscussions(prisma, rng, people.students);
  console.log(`  created ${discussions.length} discussions`);

  await seedLibraryActivity(prisma, rng, people.students, resources);
  console.log('  recorded bookmarks and downloads');

  const workspaces = await seedWorkspaces(prisma, rng, people.students);
  console.log(`  created ${workspaces.length} workspaces`);

  const mentoring = await seedMentoring(prisma, rng, people.students);
  console.log(`  created ${mentoring.workspaces.length} mentoring programs`);

  await seedPlanner(prisma, rng, people.all);
  await seedNotifications(prisma, rng, people.all);
  await seedDirectMessages(prisma, rng, people.students);
  await seedReports(prisma, rng, people.admin, {
    students: people.students,
    discussions,
    resources,
    workspaces,
    mentoring,
  });

  const contentBadges = await seedContentBadges(
    prisma,
    people.students.map((student) => student.id),
  );
  console.log(`  awarded ${contentBadges} discussion and resource badges`);

  // One final pass so a balance is never stale after any module added history.
  await rebuildBalances(
    prisma,
    people.all.map((user) => user.id),
  );

  await verify(prisma);

  const counts = {
    users: await prisma.user.count(),
    resources: await prisma.resource.count(),
    discussions: await prisma.discussion.count(),
    comments: await prisma.discussionComment.count(),
    votes: await prisma.discussionVote.count(),
    workspaces: await prisma.workspace.count(),
    workspaceMessages: await prisma.workspaceMessage.count(),
    mentoringPrograms: await prisma.mentoringWorkspace.count(),
    mentoringSessions: await prisma.mentoringSession.count(),
    reviews: await prisma.mentoringReview.count(),
    badges: await prisma.badge.count(),
    plannerTasks: await prisma.plannerTask.count(),
    notifications: await prisma.notification.count(),
    conversations: await prisma.directConversation.count(),
    reports: await prisma.report.count(),
  };

  console.log('\nSeeded data');
  for (const [name, value] of Object.entries(counts)) {
    console.log(`  ${name.padEnd(18)} ${value}`);
  }

  console.log(`\nDone in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(`Password for every seeded account: ${PASSWORD}\n`);
  console.log('Sample logins');
  console.log(`  superadmin  ${people.admin.email}`);
  for (const student of people.students.slice(0, 4)) {
    console.log(
      `  student     ${student.email}  (${student.interest.join(', ') || 'no tags'})`,
    );
  }
  console.log(
    '\nSeeded accounts are already email-verified, so they log in straight away.',
  );
  console.log(
    'If Redis is configured, restart it or wait 120s: the affinity cache is per user.',
  );
}
