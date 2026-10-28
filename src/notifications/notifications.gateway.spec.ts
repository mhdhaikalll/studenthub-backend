import { Socket } from 'socket.io';
import { extractToken } from '../auth/socket-auth.service';

const socket = (auth: unknown, authorization?: string) =>
  ({ handshake: { auth, headers: { authorization } } }) as unknown as Socket;

describe('extractToken', () => {
  it('prefers the auth payload', () => {
    expect(extractToken(socket({ token: 'a' }, 'Bearer b'))).toBe('a');
  });

  it('falls back to a Bearer header', () => {
    expect(extractToken(socket({}, 'Bearer b'))).toBe('b');
  });

  it('returns undefined for missing or non-Bearer credentials', () => {
    expect(extractToken(socket(undefined))).toBeUndefined();
    expect(extractToken(socket({ token: '' }, 'Basic abc'))).toBeUndefined();
  });
});
