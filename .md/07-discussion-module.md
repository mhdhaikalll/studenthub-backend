# Discussion Module

## Purpose

Provide a structured academic discussion and question-and-answer environment. The structure is similar to StackOverflow.

## Core Features

- Create discussion
- View discussion feed
- View discussion details
- Edit own discussion
- Delete own discussion
- Comment
- Edit/delete own comments
- Vote/upvote
- Remove own vote
- Search
- Filter
- Pagination

## Stored Counters

`Discussion.score` and `Discussion.commentCount` are denormalized so the feed can
sort and badge in SQL:

- `score` is the sum of vote values, recomputed from `DiscussionVote` inside the
  voting transaction. Sorting by `top` uses this column, not the vote row count,
  so a downvoted discussion cannot rank as popular.
- `commentCount` counts only visible comments (`isHidden = false`). It is
  incremented on comment creation, decremented on deletion, and recomputed when
  an admin hides or unhides a comment. It therefore always matches
  `GET /discussions/:id/comments`.

## Discussion Creation Flow

```text
POST /discussions
 -> JWT guard
 -> validate DTO
 -> create discussion using current user
 -> return discussion
```

## Comment Flow

```text
POST /discussions/:id/comments
 -> authenticate
 -> verify discussion exists and is visible
 -> validate content
 -> create comment and increment Discussion.commentCount in one transaction
 -> if the commenter is not the discussion author, create a
    DISCUSSION_COMMENT notification through the notification module
```

Notifications are created via `NotificationsService` so the discussion module
never writes notification rows directly and delivery stays in the realtime layer.

## Voting

```text
POST   /discussions/:id/vote   body { value: 1 | -1 }
DELETE /discussions/:id/vote
```

`POST` is an idempotent toggle: sending the same value as the current vote
removes it. `DELETE` removes the vote unconditionally. Both recompute
`Discussion.score` from the vote rows inside the same transaction and return
`{ score, viewerVote }`, so a double click cannot violate
`UNIQUE(discussionId, userId)`.

## Feed Response

`GET /discussions` is public and uses an optional JWT guard. When a valid token
is present it returns per-viewer state; anonymous requests get the neutral
defaults:

- `score` - stored vote sum
- `commentCount` - visible comments only
- `viewerVote` - `1`, `-1`, or `0`
- `viewerHasVoted` - `viewerVote !== 0`
- `content` - truncated to a 300 character excerpt

Full `content` is only returned by `GET /discussions/:id`.

## Ownership

Users can modify/delete their own content.

Moderators/admins may be given override permissions later. Admin hiding is
already implemented through `/admin/discussions` and
`/admin/discussions/:discussionId/comments/:commentId`.

`PATCH /discussions/:id` accepts `courseCode`, so an author can correct or clear
a mistyped course code. Sending an empty string clears it.

Comment mutation routes are scoped to their discussion: a comment is only
matched when both `:id` and `:commentId` agree.

## Search

Support:

- title search
- content search
- courseCode filter
- category filter
- author filter
- sorting
- pagination
- tags filter

Supported `sort` values: `relevance` (default), `recent`, `top`, `discussed`.

`sort=relevance` is the authenticated default. It scores a bounded 300-row
candidate window with the shared tag-affinity scorer (see
`03-system-design.md`), applies the same `where` filters as every other sort,
and adds `matchScore` to each item plus `meta.personalized` and
`meta.candidateWindow`. **On this sort only, `meta.total` is the scored window
size, not the table count.** Anonymous callers and authenticated callers with no
affinity fall back to `recent` with the exact count. Every other sort keeps
exact SQL ordering and `total`.

Do not load all discussions into memory for filtering.

Tags follow the shared vocabulary in `03-system-design.md`: 0-5 ordered
canonical slugs, normalized on write (`#WebDev` -> `webdev`), with `?tag=<slug>`
filtering by one normalized slug (malformed values return 400). Omitting `tags`
on create is valid; sending `[]` on update clears them.

## Suggested Endpoints

```text
GET    /discussions
POST   /discussions
GET    /discussions/:id
PATCH  /discussions/:id
DELETE /discussions/:id

POST   /discussions/:id/comments
PATCH  /discussions/:id/comments/:commentId
DELETE /discussions/:id/comments/:commentId

POST   /discussions/:id/vote
DELETE /discussions/:id/vote
```

## Notifications

A new comment generates a `DISCUSSION_COMMENT` notification for the discussion
owner (not for the commenter). Real-time delivery is handled by the notification
module on the `/notifications` socket namespace.
