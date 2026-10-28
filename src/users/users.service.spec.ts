import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

type UpdateArgs = { data: Prisma.UserUpdateInput };

function serviceWith(update: jest.Mock) {
  const prisma = { user: { update } } as unknown as PrismaService;
  return new UsersService(prisma);
}

function sentData(update: jest.Mock): Prisma.UserUpdateInput {
  return (update.mock.calls[0] as [UpdateArgs])[0].data;
}

describe('UsersService.updateMe', () => {
  it('normalizes interests and prefixes them with #', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'u1' });
    await serviceWith(update).updateMe('u1', {
      interest: ['DevOps', '#Data Science', 'devops'],
    });

    expect(sentData(update).interest).toEqual(['#devops', '#data-science']);
  });

  it('sends an empty array when interest is cleared', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'u1' });
    await serviceWith(update).updateMe('u1', { interest: [] });

    expect(sentData(update).interest).toEqual([]);
  });

  it('leaves interest untouched when it is omitted', async () => {
    const update = jest.fn().mockResolvedValue({ id: 'u1' });
    await serviceWith(update).updateMe('u1', { bio: 'hello' });

    expect(sentData(update)).toEqual({ bio: 'hello' });
  });

  it('maps P2025 to 404 and rethrows other errors', async () => {
    const missing = new Prisma.PrismaClientKnownRequestError('not found', {
      code: 'P2025',
      clientVersion: '6',
    });
    await expect(
      serviceWith(jest.fn().mockRejectedValue(missing)).updateMe('u1', {}),
    ).rejects.toThrow(NotFoundException);

    await expect(
      serviceWith(jest.fn().mockRejectedValue(new Error('db down'))).updateMe(
        'u1',
        {},
      ),
    ).rejects.toThrow('db down');
  });
});
