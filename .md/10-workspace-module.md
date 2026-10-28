# Collaboration Workspace Module

## Purpose

Provide private/group academic collaboration spaces for project teams and student groups.

## Workspace Features

- Create workspace
- View workspaces
- Join workspace
- Leave workspace
- Manage members
- Workspace roles
- Workspace discussion/chat
- Shared activity
- Future task integration

## Workspace Creation

```text
POST /workspaces
 -> authenticated user
 -> create workspace
 -> create owner membership
 -> return workspace
```

The creator automatically becomes OWNER. Creation is transactional: the
workspace row, the OWNER membership row, and the `WORKSPACE_CREATED` activity
entry are written together, and the returned `_count.members` therefore already
includes the owner.

## Workspace Tags

Workspaces carry ordered tags from the shared tag vocabulary documented in
`03-system-design.md` (canonical lowercase slug, `0..5` tags).

- `POST /workspaces` and `PATCH /workspaces/:id` accept `tags`. Omitting `tags`
  leaves them unchanged on update; sending `[]` clears them.
- `GET /workspaces?tag=<slug>` filters by one tag. The value is normalized, so
  `#WebDev` and `webdev` are equivalent; malformed values return 400.
- Order is meaningful: the first tag is the strongest signal for the
  score-based personalization ranking, so the server never re-sorts tags.

## Workspace Discovery

```text
GET /workspaces?search=&courseCode=&tag=&visibility=&scope=&sort=&page=&limit=
```

- A private workspace is only ever returned to its members. Visibility is
  enforced in SQL, so listing cannot leak private workspace names.
- `scope=all` (default) returns PUBLIC workspaces plus the caller's memberships.
- `scope=member` returns only workspaces the caller belongs to.
- `scope=owned` returns only workspaces the caller owns.
- `sort=relevance` (default) ranks a bounded 300-row candidate window with the
  shared tag-affinity scorer using workspace tags and message count. Items keep
  their existing fields; the page adds `meta.personalized` and
  `meta.candidateWindow`; **on this sort only `meta.total` is the scored window
  size, not the table count.** The
  candidate window reuses the exact same SQL `where` (including the scope and
  visibility rule), so a private workspace of another user can never enter the
  candidate set, let alone the response. Callers with no affinity fall back to
  `recent` with the exact count.
- `sort=recent` orders by `createdAt`; `sort=active` orders by message count.
  Ties fall back to `createdAt`.
- `GET /workspaces/:id` answers **404** for a private workspace the caller does
  not belong to, so existence is not disclosed. The member roster is only
  included for members; non-members browsing a PUBLIC workspace get an empty
  list because it contains student IDs.

## Membership

Roles:

```text
OWNER
ADMIN
MEMBER
```

Permissions:

| Action | OWNER | ADMIN | MEMBER |
|---|---:|---:|---:|
| View workspace | Yes | Yes | Yes |
| Send message | Yes | Yes | Yes |
| Add members | Yes | Yes | No |
| Grant ADMIN | Yes | No | No |
| Remove members | Yes | Yes (below own role) | No |
| Update workspace | Yes | Yes | No |
| Delete workspace | Yes | No | No |
| Change roles / transfer ownership | Yes | No | No |

Rules:

- Only the OWNER may grant ADMIN. An ADMIN can add MEMBERs but cannot mint peer
  admins, which would otherwise let any admin escalate the whole workspace.
- Removal requires a strictly higher rank; an ADMIN cannot remove another ADMIN.
- Self-leave is always allowed. The OWNER cannot leave: they must transfer
  ownership (`POST /workspaces/:id/transfer-ownership`) or delete the workspace.
- The OWNER cannot be removed by anyone.
- Limits: 200 members per workspace, 10 admins per workspace.
- Adding a user who is already a member returns **409**; joining twice is a
  no-op.

## Join and Leave

```text
POST   /workspaces/:id/join                 # self-join, PUBLIC + unlocked only
DELETE /workspaces/:id/members/:userId      # leave (self) or remove (admin)
POST   /workspaces/:id/transfer-ownership   # owner only, body { userId }
```

`join` is idempotent and needs no invitation: PUBLIC unlocked workspaces can be
joined directly, and a concurrent double join is absorbed rather than surfacing
a 409. Private workspaces require an admin/owner to add the member through
`POST /workspaces/:id/members`; the join endpoint returns 404 for them so it
cannot be used to probe private workspace ids.

Removing or demoting a member also evicts their sockets from the workspace room
immediately, so revoked access does not linger until the socket disconnects.

## Workspace Messaging

Messages belong to a workspace and contain:

- workspaceId
- senderId
- content
- timestamps

Both transports share one code path:

```text
POST /workspaces/:id/messages        # REST
socket event "workspace:message"     # Socket.IO
 -> verify membership
 -> verify the workspace is not locked
 -> trim and validate content (1..4000 chars)
 -> persist
 -> broadcast "workspace:message:new" to workspace:{workspaceId}
```

Because REST also broadcasts, a message sent over HTTP reaches socket clients;
a message sent over the socket is persisted identically. Socket sends are
limited to 30 messages per minute per connection, mirroring the REST throttle.

`GET /workspaces/:id/messages?limit=&cursor=&order=` is cursor-paginated on
`(createdAt, id)`. Offset pagination is intentionally not offered: an offset
into an append-only chat log skips or duplicates messages while new ones arrive.
`limit` is 1-100 (default 30), `order` is `asc` or `desc` (default `desc`), and
the response is:

```text
{ data: [...], meta: { limit, nextCursor, hasMore } }
```

An unparseable `cursor` returns 400 rather than silently restarting the page.

## Shared Activity

```text
GET /workspaces/:id/activity?page=&limit=
```

A durable, append-only feed of workspace events, visible to members only:
workspace created/updated, member added/joined/left/removed, role changed, and
ownership transferred. Each entry records the actor (nullable if the account was
deleted), a type, and a small JSON metadata payload. The feed is served newest
first with normal offset pagination.

## WebSocket Flow

```text
Client connects
 -> authenticate socket (JWT + user exists + email verified)
 -> join personal room user:{userId}
 -> verify workspace membership
 -> join workspace:{workspaceId}
 -> send message event
 -> validate membership and lock state
 -> persist message
 -> emit message to room
```

Never allow arbitrary clients to join a workspace room without membership
authorization. The handshake re-checks the user row exactly like the HTTP
strategy, so a deleted or unverified account cannot hold an unexpired token open
for the life of a connection. The shared `SocketAuthService` re-validates the
account every 5 minutes, and `/workspace` also accepts the `auth:refresh` event
so a long-lived socket can be handed a new access token without reconnecting.
CORS uses the same `CORS_ORIGIN` allow-list as the HTTP API (see
`common/cors.ts`), not an open `origin: true`, as does `/notifications`.

## Endpoints

```text
GET    /workspaces
POST   /workspaces
GET    /workspaces/:id
PATCH  /workspaces/:id
DELETE /workspaces/:id

POST   /workspaces/:id/join
POST   /workspaces/:id/members
GET    /workspaces/:id/members
PATCH  /workspaces/:id/members/:userId
DELETE /workspaces/:id/members/:userId
POST   /workspaces/:id/transfer-ownership

GET    /workspaces/:id/activity

GET    /workspaces/:id/messages
POST   /workspaces/:id/messages
```

All routes require JWT. Every `:id` / `:userId` parameter is validated as a UUID,
so malformed identifiers return 400 instead of reaching the database.
