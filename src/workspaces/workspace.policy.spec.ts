import { WorkspaceRole } from '@prisma/client';
import {
  canActOn,
  canAddMembers,
  canDelete,
  canGrantAdmin,
  canUpdate,
  decodeCursor,
  encodeCursor,
  MESSAGE_RATE_LIMIT,
  withinMessageBudget,
} from './workspace.policy';

describe('role policy', () => {
  it('enforces strictly-higher rank for removal and demotion', () => {
    expect(canActOn(WorkspaceRole.OWNER, WorkspaceRole.ADMIN)).toBe(true);
    expect(canActOn(WorkspaceRole.ADMIN, WorkspaceRole.MEMBER)).toBe(true);
    expect(canActOn(WorkspaceRole.ADMIN, WorkspaceRole.ADMIN)).toBe(false);
    expect(canActOn(WorkspaceRole.MEMBER, WorkspaceRole.MEMBER)).toBe(false);
    expect(canActOn(WorkspaceRole.ADMIN, WorkspaceRole.OWNER)).toBe(false);
  });

  it('lets only the owner grant admin', () => {
    expect(canGrantAdmin(WorkspaceRole.OWNER)).toBe(true);
    expect(canGrantAdmin(WorkspaceRole.ADMIN)).toBe(false);
  });

  it('lets owner and admin add members and update, but only owner delete', () => {
    expect(canAddMembers(WorkspaceRole.ADMIN)).toBe(true);
    expect(canAddMembers(WorkspaceRole.MEMBER)).toBe(false);
    expect(canUpdate(WorkspaceRole.ADMIN)).toBe(true);
    expect(canUpdate(WorkspaceRole.MEMBER)).toBe(false);
    expect(canDelete(WorkspaceRole.OWNER)).toBe(true);
    expect(canDelete(WorkspaceRole.ADMIN)).toBe(false);
  });
});

describe('message rate budget', () => {
  it('allows exactly the limit, then refuses the next message', () => {
    expect(withinMessageBudget(MESSAGE_RATE_LIMIT - 1)).toBe(true);
    expect(withinMessageBudget(MESSAGE_RATE_LIMIT)).toBe(true);
    expect(withinMessageBudget(MESSAGE_RATE_LIMIT + 1)).toBe(false);
  });
});

describe('message cursor', () => {
  const createdAt = new Date('2026-03-10T08:15:30.250Z');
  const id = '3f1a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8';

  it('round-trips createdAt and id exactly', () => {
    const decoded = decodeCursor(encodeCursor(createdAt, id));
    expect(decoded?.id).toBe(id);
    expect(decoded?.createdAt.toISOString()).toBe(createdAt.toISOString());
  });

  it('handles ids containing the separator character', () => {
    const oddId = 'abc|def';
    expect(decodeCursor(encodeCursor(createdAt, oddId))?.id).toBe(oddId);
  });

  it('returns null for garbage so the caller can answer 400', () => {
    expect(decodeCursor('not-a-cursor')).toBeNull();
    expect(
      decodeCursor(Buffer.from('no-separator').toString('base64url')),
    ).toBeNull();
    expect(
      decodeCursor(Buffer.from('not-a-date|someid').toString('base64url')),
    ).toBeNull();
    expect(
      decodeCursor(
        Buffer.from('2026-03-10T08:15:30.250Z|').toString('base64url'),
      ),
    ).toBeNull();
  });
});
