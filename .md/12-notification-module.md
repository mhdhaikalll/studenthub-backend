# Notification Module

## Purpose

Provide centralized notifications for important academic interactions.

## Notification Sources

- Discussion replies
- Mentoring requests
- Mentoring request decisions
- Mentoring sessions, goals and shared resources
- Mentoring program completion
- Mentoring badges
- Mentoring misconduct reports (to admins)
- Workspace invitations/activity
- Direct messages where appropriate
- Planner deadline reminders

## Data

```text
Notification
- id
- userId
- type
- title
- message
- referenceId
- isRead
- createdAt
```

## REST Endpoints

```text
GET   /notifications              paginated; ?unreadOnly=true
PATCH /notifications/:id/read
PATCH /notifications/read-all
```

All routes require JWT and are scoped to the caller; a notification belonging to
another user returns 404 rather than 403 so existence is not leaked.

## Real-Time Delivery

When an event creates a notification:

```text
Business Module
 -> NotificationsService.create()
 -> create Notification record
 -> emit notification:new on /notifications namespace
 -> user client receives event
 -> UI updates notification store
```

Use the user's private Socket.IO room:

```text
user:{userId}
```

The `/notifications` namespace authenticates the socket with the same JWT and
joins the socket to `user:{userId}` on connect.

The handshake token is the access token, sent as `auth: { token }` or an
`Authorization: Bearer <token>` header. It is verified with exactly the same
options as HTTP authentication (`auth/jwt.config.ts` feeds both `AuthModule` and
`SocketModule`), and the user row is re-read so a deleted or unverified account
is rejected.

A socket lives longer than a 15-minute access token, so:

- the account is re-validated every 5 minutes and the socket is dropped if it no
  longer qualifies;
- the client can emit `auth:refresh` with `{ token }` to hand over a refreshed
  token without reconnecting; the token must belong to the same user;
- if the token expires before a refresh, the server emits `auth:expired` and
  disconnects with `reason: 'io server disconnect'`, so the client must
  reconnect and re-authenticate.

## Rules

Users can only read/update their own notifications.

The notification module should not contain business logic for discussions, mentoring, or workspaces. It should receive requests/events from those modules.

Every business module must go through `NotificationsService.create()` rather than
writing to the `Notification` table directly. Delivery failure is logged and
swallowed, and notification fan-out never fails the originating action.
