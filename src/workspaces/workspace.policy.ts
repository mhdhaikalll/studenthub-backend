import { WorkspaceRole } from '@prisma/client';

export const MAX_MEMBERS = 200;
export const MAX_ADMINS = 10;
export const MAX_MESSAGE_LENGTH = 4000;
export const MESSAGE_RATE_LIMIT = 30;
export const MESSAGE_RATE_WINDOW_MS = 60_000;

// The counter has already been incremented, so this hit is within budget when it
// is the limit or below; the next one is refused.
export function withinMessageBudget(hits: number): boolean {
  return hits <= MESSAGE_RATE_LIMIT;
}

const RANK: Record<WorkspaceRole, number> = {
  OWNER: 3,
  ADMIN: 2,
  MEMBER: 1,
};

export function rank(role: WorkspaceRole): number {
  return RANK[role];
}

export function isPrivileged(role: WorkspaceRole): boolean {
  return rank(role) >= RANK.ADMIN;
}

// Removal and demotion both require strictly higher rank, so an ADMIN can never
// touch a peer ADMIN and nobody can touch the OWNER.
export function canActOn(actor: WorkspaceRole, target: WorkspaceRole): boolean {
  return rank(actor) > rank(target);
}

export function canAddMembers(role: WorkspaceRole): boolean {
  return isPrivileged(role);
}

export function canUpdate(role: WorkspaceRole): boolean {
  return isPrivileged(role);
}

export function canDelete(role: WorkspaceRole): boolean {
  return role === WorkspaceRole.OWNER;
}

export function canGrantAdmin(actor: WorkspaceRole): boolean {
  return actor === WorkspaceRole.OWNER;
}

export interface Cursor {
  createdAt: Date;
  id: string;
}

const CURSOR_SEPARATOR = '|';

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(
    `${createdAt.toISOString()}${CURSOR_SEPARATOR}${id}`,
    'utf8',
  ).toString('base64url');
}

// Returns null for an unparseable cursor so the caller can answer 400, never a silent restart.
export function decodeCursor(raw: string): Cursor | null {
  let text: string;
  try {
    text = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    return null;
  }

  // An ISO timestamp never contains '|', so the first one ends the date.
  const index = text.indexOf(CURSOR_SEPARATOR);
  if (index === -1) {
    return null;
  }

  const createdAt = new Date(text.slice(0, index));
  const id = text.slice(index + 1);
  if (Number.isNaN(createdAt.getTime()) || !id) {
    return null;
  }

  return { createdAt, id };
}
