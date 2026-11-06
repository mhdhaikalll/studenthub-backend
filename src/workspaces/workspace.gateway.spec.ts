import { Socket } from 'socket.io';
import { SocketAuthService } from '../auth/socket-auth.service';
import { RedisService } from '../redis/redis.service';
import { WorkspaceGateway } from './workspace.gateway';
import { MESSAGE_RATE_LIMIT } from './workspace.policy';
import { WorkspacesService } from './workspaces.service';

function build({ redisHits = null as number | null } = {}) {
  const createMessage = jest.fn().mockResolvedValue({ id: 'm1' });
  const auth = {
    userIdOf: jest.fn().mockReturnValue('user-1'),
    forget: jest.fn(),
  } as unknown as SocketAuthService;
  const workspaces = {
    createMessage,
    setBroadcaster: jest.fn(),
    isMember: jest.fn().mockResolvedValue(true),
  } as unknown as WorkspacesService;
  const hit = jest.fn().mockResolvedValue(redisHits);
  const redis = { hit } as unknown as RedisService;

  const gateway = new WorkspaceGateway(auth, workspaces, redis);
  const socket = {
    id: 's1',
    join: jest.fn(),
    leave: jest.fn(),
  } as unknown as Socket;
  const body = { workspaceId: 'w1', content: 'hello' };

  return { gateway, socket, body, createMessage, hit };
}

describe('WorkspaceGateway message budget', () => {
  it('delivers a message that is within the shared budget', async () => {
    const { gateway, socket, body, createMessage } = build({ redisHits: 1 });

    await expect(gateway.onMessage(socket, body)).resolves.toMatchObject({
      ok: true,
    });
    expect(createMessage).toHaveBeenCalled();
  });

  it('refuses the message past the shared budget', async () => {
    const { gateway, socket, body, createMessage } = build({
      redisHits: MESSAGE_RATE_LIMIT + 1,
    });

    await expect(gateway.onMessage(socket, body)).resolves.toEqual({
      ok: false,
      error: 'rate_limited',
    });
    expect(createMessage).not.toHaveBeenCalled();
  });

  it('accepts the message that reaches the limit exactly', async () => {
    const { gateway, socket, body, createMessage } = build({
      redisHits: MESSAGE_RATE_LIMIT,
    });

    await expect(gateway.onMessage(socket, body)).resolves.toMatchObject({
      ok: true,
    });
    expect(createMessage).toHaveBeenCalled();
  });

  it('falls back to the local budget when Redis is unavailable', async () => {
    const { gateway, socket, body, createMessage } = build({ redisHits: null });

    for (let i = 0; i < MESSAGE_RATE_LIMIT; i += 1) {
      await expect(gateway.onMessage(socket, body)).resolves.toMatchObject({
        ok: true,
      });
    }
    await expect(gateway.onMessage(socket, body)).resolves.toEqual({
      ok: false,
      error: 'rate_limited',
    });
    expect(createMessage).toHaveBeenCalledTimes(MESSAGE_RATE_LIMIT);
  });

  it('keys the local budget by user so extra sockets cannot widen it', async () => {
    const { gateway, socket, body, hit } = build({ redisHits: null });
    const secondSocket = { ...socket, id: 's2' } as unknown as Socket;

    for (let i = 0; i < MESSAGE_RATE_LIMIT; i += 1) {
      await gateway.onMessage(socket, body);
    }

    await expect(gateway.onMessage(secondSocket, body)).resolves.toEqual({
      ok: false,
      error: 'rate_limited',
    });
    expect(hit).toHaveBeenCalledWith('wsmsg:user-1', expect.any(Number));
  });

  it('refuses an unauthenticated socket before touching the budget', async () => {
    const { gateway, socket, body, hit } = build();
    (gateway as unknown as { auth: SocketAuthService }).auth.userIdOf = jest
      .fn()
      .mockReturnValue(undefined);

    await expect(gateway.onMessage(socket, body)).resolves.toEqual({
      ok: false,
      error: 'unauthenticated',
    });
    expect(hit).not.toHaveBeenCalled();
  });
});
