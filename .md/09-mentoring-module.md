# Peer Mentoring Module

## Purpose

Connect students seeking academic support with students willing to act as peer
mentors, and carry that relationship from a first request to a reviewed,
completed program.

The module is standalone. It reuses two existing modules without modifying
either:

- the **workspace module** for 1-to-1 chat (an auto-created private workspace);
- the **resource module** for shared files (links by resource id).

## Mentoring Profile

A student creates one mentoring profile containing:

- `expertise` - ordered canonical tags, 1-5
- `description`
- `availability` - free-text display string
- `level` - `BEGINNER | INTERMEDIATE | ADVANCED`
- `courseCodes` - course codes the mentor accepts
- `maxMentees` - capacity, `1..3`
- `isActive`
- `slots` - structured weekly availability (`weekday`, `startTime`, `endTime`)

`expertise` uses the shared tag vocabulary documented in
`03-system-design.md`: canonical slugs such as `c-programming` or `webdev`. It is
normalized on write and must keep at least one tag on update. It shares values
with user interests and content tags so mentors can be ranked consistently.

The free-text `availability` is kept for display; booking UIs should use `slots`,
because a paragraph cannot drive an availability filter or a session picker.

### Availability

Slots are wall-clock values (`weekday` + `HH:mm`) with no timezone of their own;
session `scheduledAt` is a UTC instant. The module assumes **one campus timezone**
(`Asia/Kuala_Lumpur`, `MENTORING_TIMEZONE` in `mentoring.constants.ts`) and every
conversion goes through `mentoring.time.ts`. Nothing outside that file should call
`Date#getDay()` / `getHours()`, because those read the host zone.

```text
GET /mentors/:userId/availability?from=YYYY-MM-DD&to=YYYY-MM-DD
```

Expands the mentor's weekly slots into concrete bookable windows and removes
windows that already passed or that overlap a `SCHEDULED`/`PROPOSED` session for
the mentor. Defaults to today plus 14 days, accepts at most 31 days, and returns
`{ timezone, from, to, slots, windows: [{ date, weekday, startTime, endTime }] }`.
Visibility matches the detail read: 404 for a missing/inactive profile or a
blocked pair. Auth is required because it exposes a schedule.

Trust counters are denormalized onto the profile so a discovery page never needs
an aggregate per row:

- `ratingAvg`, `ratingCount` - from reviews received
- `sessionsHeld` - sessions marked `COMPLETED`
- `completedMentorships` - programs ended
- `responseCount`, `responseHoursTotal` - decision latency

### Profile endpoints

```text
POST   /mentoring/profile
GET    /mentoring/profile        # 200 with { profile: null } when absent
PATCH  /mentoring/profile
DELETE /mentoring/profile        # soft stop: isActive = false
GET    /mentoring/profile/slots
GET    /mentoring/stats
```

All three read/write profile calls return the same `{ profile }` envelope, with
`responseHours` and `slots` derived so the client needs no follow-up request.

`GET /mentoring/profile` deliberately returns `{ profile: null }` rather than 404
so the client can render a "Become a mentor" state without treating absence as
an error. Capacity cannot be lowered below the number of mentees already
assigned.

## Mentor Discovery

```text
GET /mentors
```

Supported filters:

- `program` - partial, case-insensitive match on the student's program
- `year` - `1..6`
- `level`
- `expertise` - one canonical tag slug
- `course` - one course code, matched against `courseCodes`
- `minRating` - `1..5`
- `activeOnly` - defaults to `true`
- `hasCapacity` - only mentors below their mentee limit
- `search` - matches name, bio, description and availability together
- `availableWeekday` - `0..6`, only mentors who declare a slot that weekday
- `availableAfter` / `availableBefore` - `HH:mm`, narrow the above to slots
  touching that range; `availableAfter` without `availableWeekday` is 400
- `sort` - `relevance` (default) | `recent` | `rating` | `experienced`
- `page`, `limit`

The availability filters are an existence check ("declares a slot on this weekday
touching this range"), not "is free right now". Concrete free windows come from
`GET /mentors/:userId/availability`.

`sort=relevance` is now implemented for `GET /mentors` (it previously fell
through to `createdAt desc`). It reuses `scoreMentor` unchanged, with context
tags taken from the caller's affinity map — the same map used by the
discussion/resource/workspace feeds, strongest 10 tags — plus the explicit
`expertise` and `course` filters, over the same filtered candidate pool. Cards
gain `matchScore`, and the page gains `meta.personalized` and
`meta.candidateWindow`; **on this sort only `meta.total` is the candidate
window size, not the table count.** Anonymous callers and callers with no
affinity get `createdAt desc` with the exact count.

Rules:

- `GET /mentors` is public so a prospective mentee can browse before signing in,
  but it never returns `studentId`. Detail requires JWT and includes it.
- Filters are AND-ed. `search` is a single OR group across the mentor's own text
  and the user record, so a name match does not also require a description
  match.
- The caller never sees their own card, and blocked users are hidden in both
  directions.
- `activeOnly` defaults to true: an inactive mentor is invisible in discovery and
  their detail endpoint answers 404. Toggling `activeOnly=false` is an admin-style
  inspection, not a normal client call.
- A malformed `year`, `course` or `expertise` value returns **400**, never a
  silently unfiltered list and never a database error.

## Recommended Mentors

```text
GET /mentors/recommended?limit=&courseCode=&topic=
```

Returns mentors scored against the caller's explicit interests, tags from their
own recent discussions and uploads, the requested course, and shared program.

Scoring is deterministic and local (`scoreMentor` in `mentoring.util.ts`):

| Signal | Weight |
|---|---:|
| Expertise overlap, positional | 3.0 for the primary tag, decaying by the shared `tagPositionWeight` |
| Course code match | 2.0 |
| Same program | 1.0 |
| Rating quality | up to 1.0 |
| Free mentee slot | 0.5 |
| Response speed | up to 1.0 (72h or slower scores 0) |

Mentors already in an open request are excluded. No AI dependency or external
call is involved, per `03-system-design.md`.

## Request Flow

```text
Mentee
 -> view mentor
 -> POST /mentoring/requests   (mentorId, message, optional topic/courseCode)
 -> request created as PENDING, expiresAt = now + 7 days
 -> mentor receives notification
 -> mentor ACCEPTS, DECLINES (with a reason) or DECLINES + suggests another mentor
```

Rules enforced at creation:

- Cannot request yourself.
- Mentor must exist and be active.
- Mentor must have a free mentee slot.
- A mentee may hold at most one active mentorship at a time.
- At most 5 simultaneously PENDING requests per mentee.
- A mentor/mentee pair may have only one open (`PENDING` or `ACCEPTED`) request at
  a time, enforced by a partial unique index, not just a check.
- After a decline, the same pair cannot retry for 7 days.
- Blocked pairs cannot exchange requests in either direction.
- `topic` and `courseCode` support "Mentor me on this"; course codes normalise to
  upper case.

### Request endpoints

```text
POST  /mentoring/requests
GET   /mentoring/requests?role=&status=
GET   /mentoring/requests/stats
GET   /mentoring/requests/:id
PATCH /mentoring/requests/:id
```

- `role` is `all | mentor | mentee`, `status` is any lifecycle value.
- `GET /mentoring/requests/:id` is visible to the two participants only; anyone
  else gets **404**, not 403, so ids cannot be probed. The response includes
  `role` and `canAct` so the UI can disable impossible buttons.
- `GET /mentoring/requests/stats` returns badge counts (`pendingIncoming`,
  `pendingOutgoing`, `activeMentorships`, `completedMentorships`) without
  fetching a page.

## Status Lifecycle

```text
PENDING
  ├── ACCEPTED   -> creates the mentoring space and chat
  ├── REJECTED   (reason required, optional suggested mentor)
  ├── CANCELLED  (mentee only)
  └── EXPIRED    (system only, 7 days)

ACCEPTED
  └── COMPLETED  (when either side ends the program)
```

`EXPIRED` is never accepted from a client. `PENDING` requests expire both
opportunistically on read and via an hourly background sweep, so no scheduler
dependency is required and a missed sweep only delays the notification.

## Authorization

| Action | Mentee | Mentor |
|---|---|---|
| Cancel a pending request | Yes | No |
| Accept / decline a pending request | No | Yes |
| Complete a request | No | Yes |
| End the program from the space | Yes | Yes |
| View the request | Yes | Yes |
| Modify another user's request | No | No |

Neither party can read or modify a request they are not part of; both see 404.

Acceptance is atomic. A transaction locks the mentor's profile row, re-counts
active mentees, then flips the request. Two concurrent accepts cannot both
succeed: the loser receives **409** instead of overwriting the winner and
double-notifying.

## Accepting a Request

Acceptance provisions a mentoring space (`MentoringWorkspace`) with:

- the request it came from (unique, so provisioning is idempotent)
- mentor and mentee
- a title derived from the topic
- `status = ACTIVE`

It also creates the chat channel: a `PRIVATE` workspace owned by the mentor with
the mentee as a `MEMBER`, created through the existing `WorkspacesService`. The
chat workspace id is stored on `MentoringWorkspace.workspaceId`.

Provisioning is best-effort. If the workspace module fails, the acceptance still
stands and `ensureChat()` retries on the next overview read. Acceptance therefore
never rolls back because a chat could not be created.

## Mentoring Space

A mentoring space is the 1-to-1 program between an accepted mentor and mentee.

```text
GET    /mentoring/spaces?status=
GET    /mentoring/spaces/:id
GET    /mentoring/spaces/:id/summary
```

The overview returns:

- `role` - `MENTOR` or `MENTEE`
- `chatWorkspaceId` - pass this to the existing workspace endpoints for chat
- `goals` - with `target`, `progress` and `isAchieved`
- `progress` - `percent`, `goalsTotal`, `goalsAchieved`, `stepsDone`, `stepsTotal`
- `nextSession` - the next `SCHEDULED` session in the future
- `pastSessions` - the five most recent finished or elapsed sessions
- `resources` - files shared from the resource module
- `reviews` - all reviews for the program

### Chat

Chat is **not** reimplemented. The client uses:

```text
GET  /workspaces/:chatWorkspaceId/messages
POST /workspaces/:chatWorkspaceId/messages
socket event "workspace:message"
```

This gives mentoring the full workspace chat contract (cursor pagination,
real-time delivery, membership checks) with zero changes to the workspace module.

### Shared resources

```text
POST   /mentoring/spaces/:id/resources              body { resourceId }
GET    /mentoring/spaces/:id/resources
DELETE /mentoring/spaces/:id/resources/:resourceId
```

Sharing stores a `MentoringResourceLink` row and validates that the resource
exists. Downloads still go through `GET /resources/:id/download`, so point costs
and entitlements are unchanged and the resource module stays authoritative. A
resource deleted elsewhere simply disappears from the mentoring list.

## Goals

```text
POST   /mentoring/spaces/:id/goals
PATCH  /mentoring/spaces/:id/goals/:goalId
DELETE /mentoring/spaces/:id/goals/:goalId
```

Each goal has a `target` (steps/units) and `progress`, which the service clamps
to `target`. Reaching the target sets `isAchieved` and `completedAt` and triggers
the mentee's badge evaluation. Goal progress is what drives the overview progress
bar, so it must be updated by the pair rather than inferred.

## Sessions

```text
POST   /mentoring/spaces/:id/sessions                        # creates a PROPOSED session
GET    /mentoring/spaces/:id/sessions?scope=upcoming|past|pending|all
GET    /mentoring/spaces/:id/sessions/:sessionId             # session + event timeline
POST   /mentoring/spaces/:id/sessions/:sessionId/respond     # CONFIRM | DECLINE
POST   /mentoring/spaces/:id/sessions/:sessionId/reschedule  # propose a new time
POST   /mentoring/spaces/:id/sessions/:sessionId/cancel      # reason required
PATCH  /mentoring/spaces/:id/sessions/:sessionId             # content only
DELETE /mentoring/spaces/:id/sessions/:sessionId             # withdraw proposal / cancel
```

A session records `title`, `topic`, `scheduledAt`, `durationMinutes` (15-480),
`mode` (`ONLINE | IN_PERSON`), `location` (meeting link or room) and `notes`.

### Lifecycle

A session is a mutual appointment, so it is not created already scheduled:

```text
(create)                -> PROPOSED
PROPOSED   --confirm-->  SCHEDULED
PROPOSED   --decline-->  DECLINED      (reason required, other party only)
PROPOSED   --withdraw->  CANCELLED     (proposer only, via DELETE)
PROPOSED   --expire--->  EXPIRED       (sweep, once the start time passed)
SCHEDULED  --complete->  COMPLETED
SCHEDULED  --cancel--->  CANCELLED     (either party, reason required)
SCHEDULED  --reschedule-> SCHEDULED with `pendingScheduledAt` set
SCHEDULED  --reschedule confirm--> SCHEDULED (new time applied)
SCHEDULED  --reschedule decline--> SCHEDULED (pending snapshot cleared)
```

- **Either participant may propose; only the other participant may confirm.**
  `proposedById` records the proposer and self-confirmation is 403, so a booking
  always needs two people. The same rule applies to a reschedule through
  `pendingProposedById`.
- A **mentee** proposal must fall entirely inside one of the mentor's declared
  slots; otherwise 400. A **mentor** may propose outside their own slots because
  they are the one publishing availability; the response then carries
  `outsideAvailability: true` so the UI can warn the mentee. A mentor with no
  declared slots cannot receive mentee proposals (409).
- Proposals must start at least 30 minutes ahead (`SESSION_MIN_LEAD_MINUTES`).
- Conflicts are checked for **both sides across all mentoring spaces**: a window
  overlapping any `SCHEDULED`/`PROPOSED` session is 409.
- `PATCH` is content-only (title, topic, mode, location, notes). Sending a
  different `scheduledAt`/`durationMinutes` returns **400** pointing at
  `/reschedule`, so two clients cannot silently move a session.
- Marking a session `COMPLETED` increments the mentor's `sessionsHeld` and
  re-evaluates badges for both sides. It is the only path that does that.
- A completed session cannot be edited, rescheduled or deleted: it is part of the
  record.
- Every transition appends a `MentoringSessionEvent`; `GET .../sessions/:sessionId`
  returns the session plus its ordered `events`, and `canRespond`/`canWithdraw`
  describe what the caller may do right now.
- Either participant may schedule, respond or cancel while the program is
  `ACTIVE`. A closed program allows reads only.

### Overview session fields

`GET /mentoring/spaces/:id` returns:

- `nextSession` — the earliest `SCHEDULED` session in the future.
- `pendingSessions` — all `PROPOSED` sessions with `proposedByRole`,
  `canRespond` and `canWithdraw`.
- `overdueSessions` — up to five `SCHEDULED` sessions whose whole window has
  passed. They are never auto-completed so the pair can still mark them held or
  cancel a no-show.
- `pastSessions` — five most recent finished, declined or expired sessions.

### Reminders and expiry

The hourly maintenance sweep (`MentoringExpiryService`) also:

- expires `PROPOSED` sessions whose start time passed, notifying both sides;
- sends 24-hour and 1-hour reminders for `SCHEDULED` sessions.

Reminders are claimed with `reminded24At` / `reminded1hAt` before notifying, so
an overlapping sweep cannot double-send. Because the sweep is hourly, the 1-hour
reminder may arrive anywhere between 60 and 0 minutes before the session.

## Feedback, Ratings and Trust

Two review kinds exist:

- `SESSION` - the quick post-session star rating.
- `COMPLETION` - the end-of-program review from either side.

```text
POST /mentoring/spaces/:id/sessions/:sessionId/review   # session rating
POST /mentoring/spaces/:id/reviews                      # final review
GET  /mentoring/spaces/:id/reviews
```

Rules:

- Only participants may review.
- A session rating requires the session to be `COMPLETED`, once per side.
- A final review requires the program to have ended, once per side.
- Ratings are `1..5`. Every write recomputes the target's `ratingAvg` and
  `ratingCount` from all reviews they received.

The public mentor profile shows `sessionsHeld`, `completedMentorships`,
`ratingAvg`, `ratingCount`, `responseHours` and the five most recent completion
reviews, so a mentee can judge a mentor from evidence rather than a bio alone.

## Reports and Blocks

```text
POST  /mentoring/reports        body { workspaceId, reason, details, sessionId? }
GET   /mentoring/reports
POST  /mentoring/blocks/:userId
GET   /mentoring/blocks
PATCH /mentoring/blocks/:userId     # unblock
```

- A report must reference a mentoring space the reporter belongs to; the target
  is the other participant. This prevents reporting arbitrary users.
- `reason` is one of `HARASSMENT | NO_SHOW | INAPPROPRIATE_CONTENT | ABUSE | SPAM | OTHER`.
- Filing a report notifies every admin and leaves it `PENDING`.
- Blocks are one-way and idempotent. A blocked user cannot request the blocker,
  and both directions are hidden from each other's discovery and detail pages.
  Blocking also cancels any `PENDING` request between the pair in either
  direction, so a block cannot leave a live invitation behind.

Admin moderation is mounted under `/admin/mentoring` and reuses the existing
`RolesGuard` + `@Roles('ADMIN')` contract:

```text
GET   /admin/mentoring/reports?status=
PATCH /admin/mentoring/reports/:id     body { status, adminNote? }
```

`ACTIONED` deactivates the reported user's mentor profile, which removes them
from discovery and blocks new requests without deleting history.

## Recognition (Badges)

```text
GET /mentoring/badges
GET /mentoring/badges/catalogue
```

Mentor badges:

| Code | Requirement |
|---|---|
| `MENTOR_FIRST_MENTEE` | Accepted a first request |
| `MENTOR_TEN_SESSIONS` | 10 completed sessions |
| `MENTOR_FIVE_COMPLETED` | 5 completed programs |
| `MENTOR_TOP_RATED` | Rating >= 4.5 from at least 3 reviews |

Mentee badges:

| Code | Requirement |
|---|---|
| `MENTEE_GOAL_ACHIEVED` | At least one goal achieved |
| `MENTEE_CONSISTENT_LEARNER` | 5 completed sessions |
| `MENTEE_FIRST_PROGRAM` | One completed program |

Awarding is idempotent (`UNIQUE(userId, code)`) and each new badge creates a
`MENTORING_BADGE` notification. Badges are evaluated after acceptance, after a
session completes, when a goal is achieved, and when a program ends.

## Closing the Loop

```text
POST /mentoring/spaces/:id/end   body { reason }
GET  /mentoring/spaces/:id/summary
```

Either side may end the program. In one transaction the space becomes
`COMPLETED`, the underlying request becomes `COMPLETED`, `endedAt`, `endedById`
and `endReason` are recorded, and the mentor's `completedMentorships`
increments. The other side is notified and final reviews unlock.

The completion summary reports:

- goals: total and achieved, with the list
- sessions: proposed, scheduled, held, cancelled, declined, expired, total
  minutes, with the list
- final reviews from both sides
- closing options: `canContinue`, `canSwitchMentor`, `canBecomeMentor`

No new goals or sessions may be added to a closed program. Chat access is
retained so the pair can still read their history.

## Notifications

Every state change goes through `NotificationsService.create()`. Type mapping:

| Event | Type |
|---|---|
| Request created | `MENTORING_REQUEST` |
| Accept / decline / cancel / expire | `MENTORING_DECISION` |
| Suggested alternative mentor | `MENTORING_SUGGESTION` |
| Goal or session change, resource shared | `MENTORING_SESSION` |
| Session proposed / confirmed / declined / rescheduled / cancelled | `MENTORING_SESSION` |
| Session reminder (24h and 1h) | `MENTORING_SESSION` |
| Session proposal expired | `MENTORING_SESSION` |
| Program ended | `MENTORING_CLOSED` |
| Badge earned | `MENTORING_BADGE` |
| Report filed or resolved | `MENTORING_REPORT` |

## Data

```text
MentoringProfile      one per mentor, with denormalized trust counters
MentoringSlot         weekly availability
MentoringRequest      request lifecycle
MentoringWorkspace    1-to-1 program, unique per request
MentoringGoal         goal and progress
MentoringSession      proposed, scheduled and completed sessions
MentoringSessionEvent append-only session transition history
MentoringReview       SESSION and COMPLETION ratings
MentoringBadge        awarded recognition
MentoringReport       misconduct report + admin decision
MentoringBlock        one-way block
MentoringResourceLink shared resource reference
```

`MentoringWorkspaceStatus.ENDED` still exists in the database enum but is
**reserved and never written**: a program is `ACTIVE` then `COMPLETED`, and
`GET /mentoring/spaces?status=` no longer accepts it. Removing a Postgres enum
value is not a safe migration, so the value stays for compatibility.

## Future Recommendation

The current `scoreMentor` is a deterministic weighted sum over program, course,
expertise, year, interests and prior interactions. A learned ranking model may
replace it later, but AI must not become a prerequisite for the core mentoring
transaction.
