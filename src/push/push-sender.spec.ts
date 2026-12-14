import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { PushJob, PushSender } from './push-sender';

jest.mock('web-push', () => {
  const actual = jest.requireActual<typeof import('web-push')>('web-push');
  return { ...actual, sendNotification: jest.fn() };
});

const sendNotification = webpush.sendNotification as jest.MockedFunction<
  typeof webpush.sendNotification
>;

const JOB: PushJob = {
  userId: 'u1',
  endpoint: 'https://push.example/e1',
  message: { title: 't', body: 'b', url: '/notifications' },
};

const ROW = { endpoint: JOB.endpoint, p256dh: 'pk', auth: 'au' };

function webPushError(statusCode: number) {
  return new webpush.WebPushError('failed', statusCode, {}, '', JOB.endpoint);
}

function build(row: unknown = ROW) {
  const findFirst = jest.fn().mockResolvedValue(row);
  const deleteMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    pushSubscription: { findFirst, deleteMany },
  } as unknown as PrismaService;
  return { sender: new PushSender(prisma), findFirst, deleteMany };
}

describe('PushSender', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.VAPID_PUBLIC_KEY = 'public';
    process.env.VAPID_PRIVATE_KEY = 'private';
    process.env.VAPID_SUBJECT = 'mailto:ops@example.com';
    sendNotification.mockReset();
    sendNotification.mockResolvedValue({
      statusCode: 201,
      body: '',
      headers: {},
    });
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it('is disabled when a VAPID variable is missing', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const { sender, findFirst } = build();
    expect(sender.configured()).toBe(false);
    await expect(sender.deliver(JOB)).resolves.toBe('skipped');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('is disabled when the subject is not mailto: or https://', () => {
    process.env.VAPID_SUBJECT = 'ops@example.com';
    expect(build().sender.configured()).toBe(false);
  });

  it('sends the message as JSON with the stored keys', async () => {
    const { sender, findFirst } = build();
    await expect(sender.deliver(JOB)).resolves.toBe('sent');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { endpoint: JOB.endpoint, userId: 'u1' },
      }),
    );
    const [subscription, payload, options] = sendNotification.mock.calls[0];
    expect(subscription).toEqual({
      endpoint: JOB.endpoint,
      keys: { p256dh: 'pk', auth: 'au' },
    });
    expect(JSON.parse(payload as string)).toEqual(JOB.message);
    expect(options).toMatchObject({
      vapidDetails: {
        publicKey: 'public',
        privateKey: 'private',
        subject: 'mailto:ops@example.com',
      },
    });
  });

  it('skips a device that signed out or moved account since the job was queued', async () => {
    const { sender } = build(null);
    await expect(sender.deliver(JOB)).resolves.toBe('skipped');
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it.each([404, 410])('prunes the subscription on %i', async (status) => {
    const { sender, deleteMany } = build();
    sendNotification.mockRejectedValue(webPushError(status));
    await expect(sender.deliver(JOB)).resolves.toBe('gone');
    expect(deleteMany).toHaveBeenCalledWith({
      where: { endpoint: JOB.endpoint },
    });
  });

  it('does not retry a request the push service will always refuse', async () => {
    const { sender, deleteMany } = build();
    sendNotification.mockRejectedValue(webPushError(403));
    await expect(sender.deliver(JOB)).resolves.toBe('rejected');
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it.each([429, 500, 503])(
    'throws on %i so the queue retries',
    async (status) => {
      const { sender } = build();
      sendNotification.mockRejectedValue(webPushError(status));
      await expect(sender.deliver(JOB)).rejects.toBeInstanceOf(
        webpush.WebPushError,
      );
    },
  );

  it('throws on a network failure so the queue retries', async () => {
    const { sender } = build();
    sendNotification.mockRejectedValue(new Error('ECONNRESET'));
    await expect(sender.deliver(JOB)).rejects.toThrow('ECONNRESET');
  });
});
