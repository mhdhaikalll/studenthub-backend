# User Module

## Purpose

Manage student and admin identity and profile information after authentication.

## Responsibilities

- Get current user
- View public profile
- Update own profile
- Manage avatar/profile metadata
- Expose safe user information to other modules

## Data

User owns/references:

- Discussions
- Comments
- Resources
- Mentoring profile
- Mentoring requests
- Workspaces
- Messages
- Planner tasks
- Notifications

## Endpoints

```text
GET   /users/me
PATCH /users/me
GET   /users/:id
```

## Rules

A student can update only their own editable profile.

Sensitive fields such as:

- passwordHash
- verification tokens
- password reset tokens

must never be returned through public profile endpoints.

## Profile Fields

- fullName
- studentId
- program
- yearOfStudy
- bio
- avatarUrl
- interest
- points (read-only, see Points below)

Student ID should be unique.

Interest should be in a form of multiple tags with hastag. Example: #devops, #datascience

Rules:

- At most 10 interests, each a lowercase slug behind `#` (`#machine-learning`).
- Input is normalized on write: `DevOps`, `#DevOps` and `dev ops` all become
  `#devops`; duplicates are removed while preserving order.
- Sending `[]` clears the list; omitting `interest` leaves it unchanged.
- The interest list is the explicit input to the implemented score-based
  personalization scorer, so it uses the same vocabulary as
  `Discussion.tags`, `Resource.tags`, `Workspace.tags` and
  `MentoringProfile.expertise` (see `03-system-design.md`). It is never decayed;
  activity signals from the user's own rows are.

## Points

`User.points` is the authoritative point balance used by the resource module to
charge for downloads and reward uploads. It is:

- granted as 3 on registration and backfilled as 3 for existing accounts
- changed only by the points service, always together with a `PointTransaction`
  ledger row in the same transaction
- exposed to the client only as the integer `points` field on `GET /users/me`
  (not in the public profile, and with no transaction-history endpoint)
- never editable through `PATCH /users/me`

## Integration

The user module should be consumed by other modules through services rather than duplicating user lookup logic.
