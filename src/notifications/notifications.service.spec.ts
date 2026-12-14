import { NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { EmailService } from '../auth/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';

function build(create = jest.fn().mockResolvedValue({ id: 'n1' })) {
  const emitToUser = jest.fn();
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const userFindUnique = jest.fn().mockResolvedValue({ email: 'u1@x.my' });
  const sendNotification = jest.fn().mockResolvedValue(undefined);
  const pushSend = jest.fn().mockResolvedValue(undefined);
  const prisma = {
    notification: { create, updateMany },
    user: { findUnique: userFindUnique },
  } as unknown as PrismaService;
  const service = new NotificationsService(
    prisma,
    { emitToUser } as unknown as NotificationsGateway,
    { sendNotification } as unknown as EmailService,
    { send: pushSend } as unknown as PushService,
  );
  return {
    service,
    create,
    emitToUser,
    updateMany,
    userFindUnique,
    sendNotification,
    pushSend,
  };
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

  it('emails an allowlisted type', async () => {
    const { service, sendNotification, userFindUnique } = build();
    await service.create({
      userId: 'u1',
      type: NotificationType.WORKSPACE_INVITATION,
      title: 'Invite',
      message: 'You were invited',
    });
    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: { email: true },
    });
    expect(sendNotification).toHaveBeenCalledWith(
      'u1@x.my',
      'Invite',
      'You were invited',
    );
  });

  it('sends no email for an in-app-only type', async () => {
    const { service, sendNotification, userFindUnique } = build();
    await service.create({
      userId: 'u1',
      type: NotificationType.DISCUSSION_COMMENT,
      title: 't',
      message: 'm',
    });
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('does not reject when the email provider fails', async () => {
    const { service, sendNotification } = build();
    sendNotification.mockRejectedValue(new Error('smtp down'));
    await expect(
      service.create({
        userId: 'u1',
        type: NotificationType.REPORT,
        title: 't',
        message: 'm',
      }),
    ).resolves.toEqual({ id: 'n1' });
  });
  it('pushes the deep link and the row id to the user’s devices', async () => {
    const { service, pushSend } = build();
    await service.create({
      userId: 'u1',
      type: NotificationType.DISCUSSION_COMMENT,
      title: 'New comment',
      message: 'Someone replied',
      referenceId: 'd1',
    });
    expect(pushSend).toHaveBeenCalledWith({
      userId: 'u1',
      title: 'New comment',
      body: 'Someone replied',
      tag: NotificationType.DISCUSSION_COMMENT,
      url: '/discussions/d1',
      notificationId: 'n1',
    });
  });

  it('lets the producer choose the url, and never stores it', async () => {
    const { service, create, pushSend } = build();
    await service.create({
      userId: 'admin',
      type: NotificationType.REPORT,
      title: 'New report needs review',
      message: 'm',
      referenceId: 'r1',
      url: '/admin/reports',
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 'admin',
        type: NotificationType.REPORT,
        title: 'New report needs review',
        message: 'm',
        referenceId: 'r1',
      },
    });
    expect(pushSend).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/admin/reports' }),
    );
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
