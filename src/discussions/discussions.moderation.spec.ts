import type { BadgesService } from '../badges/badges.service';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { DiscussionsService } from './discussions.service';

function build({ visibleComments = 3 } = {}) {
  const commentUpdate = jest
    .fn()
    .mockResolvedValue({ id: 'c1', isHidden: true });
  const commentCount = jest.fn().mockResolvedValue(visibleComments);
  const discussionUpdateInTx = jest.fn().mockResolvedValue({});

  const tx = {
    discussionComment: { update: commentUpdate, count: commentCount },
    discussion: { update: discussionUpdateInTx },
  };

  const discussionFindUnique = jest.fn().mockResolvedValue({ id: 'd1' });
  const discussionUpdate = jest
    .fn()
    .mockResolvedValue({ id: 'd1', isHidden: true });
  const commentFindFirst = jest.fn().mockResolvedValue({ id: 'c1' });

  const prisma = {
    discussion: { findUnique: discussionFindUnique, update: discussionUpdate },
    discussionComment: { findFirst: commentFindFirst },
    $transaction: jest
      .fn()
      .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  const service = new DiscussionsService(
    prisma,
    { create: jest.fn() } as unknown as NotificationsService,
    new PersonalizationService(prisma),
    { evaluateContent: jest.fn() } as unknown as BadgesService,
  );

  return {
    service,
    discussionUpdate,
    discussionFindUnique,
    commentFindFirst,
    commentUpdate,
    discussionUpdateInTx,
  };
}

describe('DiscussionsService.moderate', () => {
  it('sets isHidden without deleting the row', async () => {
    const { service, discussionUpdate } = build();
    await expect(service.moderate('d1', true)).resolves.toMatchObject({
      isHidden: true,
    });
    expect(discussionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isHidden: true } }),
    );
  });

  it('404s for a missing discussion', async () => {
    const { service, discussionFindUnique } = build();
    discussionFindUnique.mockResolvedValue(null);
    await expect(service.moderate('ghost', true)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('DiscussionsService.moderateComment', () => {
  it('recomputes commentCount from visible comments, not by ±1', async () => {
    const { service, discussionUpdateInTx } = build({ visibleComments: 2 });
    await service.moderateComment('d1', 'c1', true);

    expect(discussionUpdateInTx).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { commentCount: 2 },
    });
  });

  it('handles unhiding the same way', async () => {
    const { service, commentUpdate, discussionUpdateInTx } = build({
      visibleComments: 4,
    });
    commentUpdate.mockResolvedValue({ id: 'c1', isHidden: false });

    await service.moderateComment('d1', 'c1', false);
    expect(discussionUpdateInTx).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { commentCount: 4 },
    });
  });

  it('404s when the comment does not belong to the discussion', async () => {
    const { service, commentFindFirst } = build();
    commentFindFirst.mockResolvedValue(null);
    await expect(service.moderateComment('d1', 'other', true)).rejects.toThrow(
      NotFoundException,
    );
  });
});
