import type { PrismaService } from '../prisma/prisma.service';
import { BadgeCountersService } from './badge-counters.service';

describe('BadgeCountersService.content', () => {
  function setup(votes: unknown[], downloads: unknown[]) {
    const voteGroup = jest
      .fn<Promise<unknown>, [{ where: unknown }]>()
      .mockResolvedValue(votes);
    const downloadGroup = jest
      .fn<Promise<unknown>, [{ where: unknown }]>()
      .mockResolvedValue(downloads);
    const prisma = {
      discussionVote: { groupBy: voteGroup },
      resourceDownload: { groupBy: downloadGroup },
    } as unknown as PrismaService;
    return {
      service: new BadgeCountersService(prisma),
      voteGroup,
      downloadGroup,
    };
  }

  it('counts only other students on the owner’s visible content', async () => {
    const { service, voteGroup, downloadGroup } = setup([], []);
    await service.content('u1');
    expect(voteGroup.mock.calls[0][0].where).toEqual({
      userId: { not: 'u1' },
      discussion: { authorId: 'u1', isHidden: false },
    });
    expect(downloadGroup.mock.calls[0][0].where).toEqual({
      userId: { not: 'u1' },
      resource: { uploaderId: 'u1', isHidden: false },
    });
  });

  it('takes the best single item, and floors a negative score at zero', async () => {
    const { service } = setup(
      [{ discussionId: 'd1', _sum: { value: -3 } }],
      [{ resourceId: 'r1', _count: { userId: 7 } }],
    );
    expect(await service.content('u1')).toEqual({
      bestQuestionScore: 0,
      bestResourceDownloaders: 7,
    });
  });

  it('reads zero when there is no content', async () => {
    const { service } = setup([], []);
    expect(await service.content('u1')).toEqual({
      bestQuestionScore: 0,
      bestResourceDownloaders: 0,
    });
  });
});
