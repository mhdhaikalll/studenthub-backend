import { COUNTS } from './counts';
import { DISCUSSION_CATEGORIES, TAGS } from '../seed-data/academics';
import {
  COMMENT_BODIES,
  DISCUSSION_BODIES,
  DISCUSSION_TITLES,
} from '../seed-data/content';
import type { SeededUser } from './users';
import type { Rng } from './random';
import { Db } from './ledger';

export interface SeededDiscussion {
  id: string;
  authorId: string;
  tags: string[];
  title: string;
  createdAt: Date;
  score: number;
  commentCount: number;
}

const interestOf = (user: SeededUser) =>
  user.interest.map((tag) => tag.replace(/^#/, ''));

export async function seedDiscussions(
  db: Db,
  rng: Rng,
  students: SeededUser[],
): Promise<SeededDiscussion[]> {
  const created = await db.discussion.createManyAndReturn({
    data: Array.from({ length: COUNTS.discussions }, (_, index) => {
      const author = rng.pick(students);
      const ownTags = interestOf(author);
      // Two thirds of threads sit in the author's own interest cluster, so the
      // per-user personalised feed has a clear signal to rank on.
      const primary =
        ownTags.length && rng.chance(0.67) ? rng.pick(ownTags) : rng.pick(TAGS);
      const secondary = rng.pick(TAGS.filter((tag) => tag !== primary));
      const title = rng.pick(DISCUSSION_TITLES);
      const body = rng.pick(DISCUSSION_BODIES);

      return {
        authorId: author.id,
        title,
        content: `${body}\n\nSpecifically about ${primary.replace(/-/g, ' ')} for ${author.courseCode}.`,
        category: rng.pick(DISCUSSION_CATEGORIES),
        courseCode: rng.chance(0.8) ? author.courseCode : null,
        tags: rng.chance(0.15)
          ? []
          : [primary, secondary].slice(0, rng.chance(0.5) ? 2 : 1),
        createdAt: new Date(
          Date.now() - (COUNTS.discussions - index) * 3_600_000 * 10,
        ),
      };
    }),
    select: {
      id: true,
      authorId: true,
      tags: true,
      title: true,
      createdAt: true,
    },
  });

  const comments: {
    discussionId: string;
    authorId: string;
    content: string;
    createdAt: Date;
  }[] = [];
  for (const discussion of created) {
    const count = rng.int(1, 6);
    const commenters = rng.sample(
      students.filter((student) => student.id !== discussion.authorId),
      count,
    );
    commenters.forEach((commenter, index) => {
      comments.push({
        discussionId: discussion.id,
        authorId: commenter.id,
        content: rng.pick(COMMENT_BODIES),
        createdAt: new Date(
          discussion.createdAt.getTime() + (index + 1) * 3_600_000,
        ),
      });
    });
  }
  await db.discussionComment.createMany({ data: comments });

  // One vote per viewer per discussion; a wrong vote only appears on rows the
  // voter otherwise agrees with, so the score never looks random.
  const votes: {
    discussionId: string;
    userId: string;
    value: number;
    createdAt: Date;
  }[] = [];
  for (const discussion of created) {
    const voters = rng.sample(
      students.filter((student) => student.id !== discussion.authorId),
      rng.int(0, 14),
    );
    for (const voter of voters) {
      const likes = interestOf(voter).some((tag) =>
        discussion.tags.includes(tag),
      );
      votes.push({
        discussionId: discussion.id,
        userId: voter.id,
        value: likes && rng.chance(0.08) ? -1 : 1,
        createdAt: new Date(
          discussion.createdAt.getTime() + rng.int(1, 48) * 3_600_000,
        ),
      });
    }
  }
  if (votes.length) {
    await db.discussionVote.createMany({ data: votes });
  }

  const commentCounts = new Map<string, number>();
  for (const comment of comments) {
    commentCounts.set(
      comment.discussionId,
      (commentCounts.get(comment.discussionId) ?? 0) + 1,
    );
  }
  const scores = new Map<string, number>();
  for (const vote of votes) {
    scores.set(
      vote.discussionId,
      (scores.get(vote.discussionId) ?? 0) + vote.value,
    );
  }

  const updatedAt = new Date();
  await Promise.all(
    created.map((discussion) =>
      db.discussion.update({
        where: { id: discussion.id },
        data: {
          score: scores.get(discussion.id) ?? 0,
          commentCount: commentCounts.get(discussion.id) ?? 0,
          updatedAt,
        },
      }),
    ),
  );

  return created.map((discussion) => ({
    ...discussion,
    score: scores.get(discussion.id) ?? 0,
    commentCount: commentCounts.get(discussion.id) ?? 0,
  }));
}
