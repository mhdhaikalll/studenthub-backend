import type { BadgesService } from '../badges/badges.service';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { DiscussionsService } from './discussions.service';

type VoteRow = { id: string; value: number };

function build(existing?: VoteRow, hidden = false) {
  const votes: VoteRow[] = existing ? [{ ...existing }] : [];
  const discussionUpdates: unknown[] = [];

  const tx = {
    discussionVote: {
      findUnique: jest.fn().mockResolvedValue(existing ?? null),
      delete: jest.fn().mockImplementation(() => {
        votes.length = 0;
        return Promise.resolve({});
      }),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: { value: number } }) => {
          votes[0].value = data.value;
          return Promise.resolve({});
        }),
      create: jest.fn().mockImplementation(({ data }: { data: VoteRow }) => {
        votes.push(data);
        return Promise.resolve({});
      }),
      deleteMany: jest.fn().mockImplementation(() => {
        votes.length = 0;
        return Promise.resolve({ count: 0 });
      }),
      aggregate: jest.fn().mockImplementation(() =>
        Promise.resolve({
          _sum: {
            value: votes.reduce((total, vote) => total + vote.value, 0),
          },
        }),
      ),
    },
    discussion: {
      update: jest.fn().mockImplementation((args: unknown) => {
        discussionUpdates.push(args);
        return Promise.resolve({});
      }),
    },
  };

  const prisma = {
    discussion: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          hidden ? null : { id: 'd1', authorId: 'author', title: 'T' },
        ),
      findUnique: jest.fn().mockResolvedValue({ authorId: 'author' }),
    },
    discussionVote: {
      findUnique: jest.fn().mockResolvedValue(existing ?? null),
    },
    $transaction: jest
      .fn()
      .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  const evaluateContent = jest.fn();
  const service = new DiscussionsService(
    prisma,
    { create: jest.fn() } as unknown as NotificationsService,
    new PersonalizationService(prisma),
    { evaluateContent } as unknown as BadgesService,
  );
  return { service, tx, discussionUpdates, evaluateContent };
}

describe('DiscussionsService.vote', () => {
  it('re-checks the author’s badges, not the voter’s', async () => {
    const { service, evaluateContent } = build();
    await service.vote('d1', 'u1', 1);
    expect(evaluateContent).toHaveBeenCalledWith('author');
    expect(evaluateContent).not.toHaveBeenCalledWith('u1');
  });

  it('creates a vote and recomputes the stored score', async () => {
    const { service, tx } = build();
    await expect(service.vote('d1', 'u1', 1)).resolves.toEqual({
      score: 1,
      viewerVote: 1,
    });
    expect(tx.discussionVote.create).toHaveBeenCalled();
  });

  it('toggles the same value off', async () => {
    const { service, tx } = build({ id: 'v1', value: 1 });
    await service.vote('d1', 'u1', 1);
    expect(tx.discussionVote.delete).toHaveBeenCalledWith({
      where: { id: 'v1' },
    });
  });

  it('flips an opposite vote instead of duplicating it', async () => {
    const { service, tx } = build({ id: 'v1', value: 1 });
    await expect(service.vote('d1', 'u1', -1)).resolves.toEqual({
      score: -1,
      viewerVote: -1,
    });
    expect(tx.discussionVote.update).toHaveBeenCalledWith({
      where: { id: 'v1' },
      data: { value: -1 },
    });
  });

  it('refuses to vote on a hidden or missing discussion', async () => {
    const { service } = build(undefined, true);
    await expect(service.vote('d1', 'u1', 1)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('DiscussionsService.unvote', () => {
  it('removes the vote unconditionally and returns a zero viewerVote', async () => {
    const { service } = build({ id: 'v1', value: -1 });
    await expect(service.unvote('d1', 'u1')).resolves.toEqual({
      score: 0,
      viewerVote: 0,
    });
  });
});

describe('DiscussionsService ownership', () => {
  it('rejects editing someone else’s discussion', async () => {
    const { service } = build();
    await expect(
      service.update('d1', { id: 'intruder', role: 'STUDENT' }, {}),
    ).rejects.toThrow(ForbiddenException);
  });
});
