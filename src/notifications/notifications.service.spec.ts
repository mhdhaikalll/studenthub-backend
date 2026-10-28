import { NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

function build(create = jest.fn().mockResolvedValue({ id: 'n1' })) {
  const emitToUser = jest.fn();
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    notification: { create, updateMany },
  } as unknown as PrismaService;
  const service = new NotificationsService(prisma, {
    emitToUser,
  } as unknown as NotificationsGateway);
  return { service, create, emitToUser, updateMany };
}

describe('NotificationsService.create', () => {
  it('emits notification:new to the owning user', async () => {
    const { service, emitToUser } = build();
    await service.create({
      userId: 'u1',
      type: NotificationType.SYSTEM,
      title: 't',
      message: 'm',
    });
    expect(emitToUser).toHaveBeenCalledWith('u1', { id: 'n1' });
  });

  it('swallows a failure so the originating action survives', async () => {
    const { service } = build(
      jest.fn().mockRejectedValue(new Error('db down')),
    );
    await expect(
      service.create({
        userId: 'u1',
        type: NotificationType.SYSTEM,
        title: 't',
        message: 'm',
      }),
    ).resolves.toBeNull();
  });
});

describe('NotificationsService.markRead', () => {
  it('scopes the update to the caller', async () => {
    const { service, updateMany } = build();
    await service.markRead('u1', 'n1');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'n1', userId: 'u1' },
      data: { isRead: true },
    });
  });

  it('returns 404 when the row is not the caller’s', async () => {
    const { service, updateMany } = build();
    updateMany.mockResolvedValue({ count: 0 });
    await expect(service.markRead('u1', 'other')).rejects.toThrow(
      NotFoundException,
    );
  });
});
