import { Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { PushJob, PushSender } from './push-sender';
import { PushService } from './push.service';

const SUB = {
  endpoint: 'https://push.example/e1',
  p256dh: 'pk',
  auth: 'au',
};

function build(options: { configured?: boolean; queue?: boolean } = {}) {
  const upsert = jest.fn<Promise<unknown>, unknown[]>().mockResolvedValue({});
  const deleteMany = jest
    .fn<Promise<unknown>, unknown[]>()
    .mockResolvedValue({ count: 1 });
  const findMany = jest
    .fn<Promise<unknown[]>, unknown[]>()
    .mockResolvedValue([
      { endpoint: 'https://push.example/e1' },
      { endpoint: 'https://push.example/e2' },
    ]);
  const prisma = {
    pushSubscription: { upsert, deleteMany, findMany },
  } as unknown as PrismaService;

  const deliver = jest
    .fn<Promise<unknown>, [PushJob]>()
    .mockResolvedValue('sent');
  const sender = {
    configured: () => options.configured ?? true,
    deliver,
  } as unknown as PushSender;

  const addBulk = jest.fn<Promise<unknown>, unknown[]>().mockResolvedValue([]);
  const queue = options.queue
    ? ({ addBulk } as unknown as Queue<PushJob>)
    : undefined;

  return {
    service: new PushService(prisma, sender, queue),
    upsert,
    deleteMany,
    findMany,
    deliver,
    addBulk,
  };
}

describe('PushService.subscribe', () => {
  it('upserts on the endpoint so a device can move accounts', async () => {
    const { service, upsert } = build();
    await service.subscribe('u1', SUB);
    const calls = upsert.mock.calls[0] as [
      { where: { endpoint: string }; update: { userId: string } },
    ];
    expect(calls[0].where).toEqual({ endpoint: SUB.endpoint });
    expect(calls[0].update.userId).toBe('u1');
  });
});

describe('PushService.unsubscribe', () => {
  it('scopes the delete to the caller', async () => {
    const { service, deleteMany } = build();
    await service.unsubscribe('u1', SUB.endpoint);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { endpoint: SUB.endpoint, userId: 'u1' },
    });
  });
});

describe('PushService.send', () => {
  it('is a no-op without VAPID keys', async () => {
    const { service, findMany, deliver } = build({ configured: false });
    await service.send({ userId: 'u1', title: 't', body: 'b' });
    expect(findMany).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  it('enqueues one job per device when a queue is available', async () => {
    const { service, addBulk, deliver } = build({ queue: true });
    await service.send({
      userId: 'u1',
      title: 't',
      body: 'b',
      url: '/discussions/d1',
      tag: 'DISCUSSION_COMMENT',
      notificationId: 'n1',
    });

    expect(deliver).not.toHaveBeenCalled();
    const [jobs] = addBulk.mock.calls[0] as [{ name: string; data: PushJob }[]];
    expect(jobs.map((job) => job.data.endpoint)).toEqual([
      'https://push.example/e1',
      'https://push.example/e2',
    ]);
    expect(jobs[0].data).toEqual({
      userId: 'u1',
      endpoint: 'https://push.example/e1',
      message: {
        title: 't',
        body: 'b',
        url: '/discussions/d1',
        tag: 'DISCUSSION_COMMENT',
        notificationId: 'n1',
      },
    });
  });

  it('never puts device keys in the queue', async () => {
    const { service, addBulk } = build({ queue: true });
    await service.send({ userId: 'u1', title: 't', body: 'b' });
    const serialised = JSON.stringify(addBulk.mock.calls[0]);
    expect(serialised).not.toContain('p256dh');
    expect(serialised).not.toContain('auth');
  });

  it('delivers inline without a queue', async () => {
    const { service, deliver } = build();
    await service.send({ userId: 'u1', title: 't', body: 'b' });
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it('falls back to the notification centre when no url is given', async () => {
    const { service, deliver } = build();
    await service.send({ userId: 'u1', title: 't', body: 'b' });
    expect(deliver.mock.calls[0][0].message.url).toBe('/notifications');
  });

  it('clips long text to keep the payload under the 4 KB limit', async () => {
    const { service, deliver } = build();
    await service.send({
      userId: 'u1',
      title: 'x'.repeat(500),
      body: 'y'.repeat(5000),
    });
    const { message } = deliver.mock.calls[0][0];
    expect(message.title.length).toBeLessThanOrEqual(120);
    expect(message.body.length).toBeLessThanOrEqual(400);
    expect(message.body.endsWith('…')).toBe(true);
  });

  it('does not reject when delivery or the queue fails', async () => {
    const inline = build();
    inline.deliver.mockRejectedValue(new Error('offline'));
    await expect(
      inline.service.send({ userId: 'u1', title: 't', body: 'b' }),
    ).resolves.toBeUndefined();

    const queued = build({ queue: true });
    queued.addBulk.mockRejectedValue(new Error('redis down'));
    await expect(
      queued.service.send({ userId: 'u1', title: 't', body: 'b' }),
    ).resolves.toBeUndefined();
  });

  it('does nothing for a user with no devices', async () => {
    const { service, findMany, addBulk } = build({ queue: true });
    findMany.mockResolvedValue([]);
    await service.send({ userId: 'u1', title: 't', body: 'b' });
    expect(addBulk).not.toHaveBeenCalled();
  });
});
