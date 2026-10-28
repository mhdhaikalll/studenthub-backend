# Student Community Web Application for Academic Resource Sharing and Peer Collaboration - System Design

## 1. Architecture Overview

The system uses a separated frontend/backend architecture:

```text
+---------------------------+
|       React Frontend      |
| React + TypeScript        |
| ShadCN UI + Zustand       |
+-------------+-------------+
              |
             REST
              |
+-------------v-------------+
|       NestJS Backend      |
| Modules / Controllers     |
| Services / Guards / DTOs  |
+-------------+-------------+
              |
        Prisma ORM
              |
+-------------v-------------+
|       PostgreSQL          |
+---------------------------+
```

The frontend is responsible for presentation, client-side state, navigation, and user interaction. The NestJS backend is the authoritative application layer for business rules, authorization, validation, database access, and real-time events. Prisma provides typed database access to PostgreSQL.

NestJS is designed around modular, injectable application components, while Prisma provides a TypeScript-oriented ORM layer for PostgreSQL/NestJS applications. See the official NestJS and Prisma documentation for implementation details. 

## 2. Technology Stack

### Frontend

- React
- TypeScript
- ShadCN UI
- Zustand
- Zod
- PWA module/manifest support
- Socket.IO client where real-time features are consumed

### Backend

- NestJS
- TypeScript
- REST API
- WebSocket Gateway
- Socket.IO
- Redis Pub/Sub
- BullMQ
- Passport/JWT authentication
- bcrypt
- class-validator / class-transformer
- ConfigModule
- Swagger/OpenAPI if enabled
- Cloudflare Worker

### Database

- PostgreSQL
- Prisma ORM
- Prisma Migrate
- Cloudflare R2 (Object Storage)

### Development

- Node.js
- Git
- GitHub
- Postman
- Docker where required

## 3. Backend Architectural Rules

Use a feature/module-oriented NestJS structure:

```text
src/
  auth/
  users/
  discussions/
  resources/
  mentoring/
  workspaces/
  messages/
  planner/
  notifications/
  points/
  personalization/
  common/
  prisma/
```

Each feature should normally contain:

```text
feature/
  feature.module.ts
  feature.controller.ts
  feature.service.ts
  dto/
  guards/        # only where feature-specific
  types/         # only where needed
```

Controllers should handle HTTP transport concerns. Services should contain business logic. Prisma access should be centralized through PrismaService and not duplicated throughout controllers.

## 4. Database Design

### User

```text
User
- id UUID PK
- email UNIQUE
- passwordHash nullable
- fullName
- studentId UNIQUE
- program
- yearOfStudy
- bio nullable
- avatarUrl nullable
- interest (tag list, `#slug` form)
- role
- isEmailVerified
- createdAt
- updatedAt
```

A nullable passwordHash allows future OAuth/Google authentication without forcing password credentials for externally authenticated users.

### Discussion

```text
Discussion
- id UUID PK
- authorId FK -> User.id
- title
- content
- category
- courseCode nullable
- tags
- isHidden
- score
- commentCount
- createdAt
- updatedAt
```

### DiscussionComment

```text
DiscussionComment
- id UUID PK
- discussionId FK -> Discussion.id
- authorId FK -> User.id
- content
- createdAt
- updatedAt
```

### DiscussionVote

```text
DiscussionVote
- id UUID PK
- discussionId FK -> Discussion.id
- userId FK -> User.id
- value
- createdAt

UNIQUE(discussionId, userId)
```

### Resource

```text
Resource
- id UUID PK
- uploaderId FK -> User.id
- title
- description nullable
- fileUrl
- fileName
- fileType
- fileSize
- courseCode nullable
- category
- tags
- createdAt
- updatedAt
```

### ResourceBookmark

```text
ResourceBookmark
- id UUID PK
- resourceId FK -> Resource.id
- userId FK -> User.id
- createdAt

UNIQUE(resourceId, userId)
```

### ResourceDownload

```text
ResourceDownload
- id UUID PK
- userId FK -> User.id
- resourceId FK -> Resource.id
- pointsCharged
- createdAt

UNIQUE(userId, resourceId)
```

Entitlement record proving a user already paid for a resource, so re-downloads
are free. Cascades on resource or user deletion.

### PointTransaction

```text
PointTransaction
- id UUID PK
- userId FK -> User.id
- type (WELCOME | UPLOAD_REWARD | DOWNLOAD | ADJUSTMENT)
- amount (signed)
- balanceAfter
- resourceId nullable
- checksumSha256 nullable
- createdAt

UNIQUE(userId, checksumSha256)
```

Append-only ledger. `User.points` is the denormalized balance and must always
equal the sum of a user's ledger amounts. The unique constraint makes upload
rewards idempotent per document, so delete-and-re-upload cannot farm points.
NULL checksums do not conflict, so welcome/download/adjustment rows are
unaffected.

### MentoringProfile

```text
MentoringProfile
- id UUID PK
- userId UNIQUE FK -> User.id
- expertise
- description
- availability          (free-text display)
- level                 (BEGINNER | INTERMEDIATE | ADVANCED)
- courseCodes           (course codes the mentor accepts)
- maxMentees            (capacity, 1..3)
- isActive
- ratingAvg / ratingCount
- sessionsHeld / completedMentorships
- responseCount / responseHoursTotal
- createdAt
- updatedAt
```

Trust counters are denormalized from reviews and sessions so mentor discovery
never aggregates per row. See `09-mentoring-module.md` for the recomputation
rules.

### MentoringSlot

```text
MentoringSlot
- id UUID PK
- userId FK -> User.id
- weekday (0 = Sunday .. 6 = Saturday)
- startTime ("HH:mm") / endTime
- createdAt

UNIQUE(userId, weekday, startTime)
```

Structured weekly availability, so the frontend can filter or book without
parsing the free-text availability string.

### MentoringRequest

```text
MentoringRequest
- id UUID PK
- mentorId FK -> User.id
- menteeId FK -> User.id
- message
- topic nullable
- courseCode nullable
- status
- decisionReason nullable      (required when declining)
- suggestedMentorId nullable   (alternative mentor on decline)
- respondedAt nullable
- expiresAt                    (7 days after creation)
- createdAt
- updatedAt

UNIQUE(mentorId, menteeId) WHERE status IN (PENDING, ACCEPTED)
```

The partial unique index is the race-free guard against duplicate open requests;
service-level checks alone cannot make that atomic.

Status:

```text
PENDING
ACCEPTED
REJECTED
CANCELLED
COMPLETED
EXPIRED      (system only)
```

### MentoringWorkspace

```text
MentoringWorkspace
- id UUID PK
- requestId UNIQUE FK -> MentoringRequest.id
- mentorId / menteeId FK -> User.id
- status                  (ACTIVE | COMPLETED; ENDED is reserved, never written)
- title
- goalSummary nullable
- workspaceId UNIQUE nullable   (chat, owned by the workspace module)
- startedAt / endedAt nullable
- endedById nullable / endReason nullable
- createdAt / updatedAt
```

The 1-to-1 mentoring program. Chat is delegated to the existing workspace module
through `workspaceId`; the mentoring module owns goals, sessions, reviews and
lifecycle.

### MentoringGoal

```text
MentoringGoal
- id UUID PK
- workspaceId FK -> MentoringWorkspace.id
- title
- description nullable
- target / progress
- isAchieved / completedAt nullable
- createdAt / updatedAt
```

### MentoringSession

```text
MentoringSession
- id UUID PK
- workspaceId FK -> MentoringWorkspace.id
- mentorId / menteeId FK -> User.id
- title / topic nullable
- scheduledAt
- durationMinutes
- mode (ONLINE | IN_PERSON)
- location nullable
- status (PROPOSED | SCHEDULED | COMPLETED | CANCELLED | DECLINED | EXPIRED)
- notes nullable / completedAt nullable
- proposedById nullable        (who proposed; the other side must confirm)
- declineReason nullable
- pending reschedule snapshot: pendingScheduledAt / pendingDurationMinutes /
  pendingProposedById / pendingReason
- reminder markers: reminded24At / reminded1hAt
- createdAt / updatedAt
```

A session starts as `PROPOSED` and becomes `SCHEDULED` only when the other
participant confirms, so the row records both the booking and its consent. The
`pending*` columns hold a reschedule that is waiting for a decision while the
live time stays in place.

### MentoringSessionEvent

```text
MentoringSessionEvent
- id UUID PK
- sessionId FK -> MentoringSession.id
- workspaceId
- actorId nullable FK -> User.id   (null for system transitions)
- type (PROPOSED | CONFIRMED | RESCHEDULE_PROPOSED | RESCHEDULE_CONFIRMED |
        RESCHEDULE_DECLINED | DECLINED | CANCELLED | COMPLETED | EXPIRED |
        REMINDER_SENT)
- fromScheduledAt / toScheduledAt nullable
- reason nullable
- createdAt
```

Append-only trail behind `GET /mentoring/spaces/:id/sessions/:sessionId`.

### MentoringReview

```text
MentoringReview
- id UUID PK
- workspaceId FK -> MentoringWorkspace.id
- sessionId nullable FK -> MentoringSession.id
- authorId / targetId FK -> User.id
- kind (SESSION | COMPLETION)
- rating (1..5)
- comment nullable
- createdAt

UNIQUE(sessionId, authorId)
UNIQUE(workspaceId, authorId, kind)
```

`SESSION` rows are the quick post-session rating; `COMPLETION` rows are the
end-of-program reviews. Both feed the recipient's denormalized rating.

### MentoringBadge

```text
MentoringBadge
- id UUID PK
- userId FK -> User.id
- code
- audience (MENTOR | MENTEE)
- label / description
- awardedAt

UNIQUE(userId, code)
```

### MentoringReport

```text
MentoringReport
- id UUID PK
- reporterId / targetUserId FK -> User.id
- workspaceId / sessionId nullable
- reason (HARASSMENT | NO_SHOW | INAPPROPRIATE_CONTENT | ABUSE | SPAM | OTHER)
- details
- status (PENDING | REVIEWED | DISMISSED | ACTIONED)
- reviewedById nullable / reviewedAt nullable / adminNote nullable
- createdAt / updatedAt
```

### MentoringBlock

```text
MentoringBlock
- id UUID PK
- userId FK -> User.id
- blockedUserId FK -> User.id
- createdAt

UNIQUE(userId, blockedUserId)
```

### MentoringResourceLink

```text
MentoringResourceLink
- id UUID PK
- workspaceId FK -> MentoringWorkspace.id
- resourceId (no FK: the resource module is not modified)
- addedById
- createdAt

UNIQUE(workspaceId, resourceId)
```

### Workspace

```text
Workspace
- id UUID PK
- ownerId FK -> User.id
- name
- description
- courseCode nullable
- visibility
- isLocked
- tags
- createdAt
- updatedAt
```

### WorkspaceMember

```text
WorkspaceMember
- id UUID PK
- workspaceId FK -> Workspace.id
- userId FK -> User.id
- role
- joinedAt

UNIQUE(workspaceId, userId)
```

Suggested workspace roles:

```text
OWNER
ADMIN
MEMBER
```

### WorkspaceMessage

```text
WorkspaceMessage
- id UUID PK
- workspaceId FK -> Workspace.id
- senderId FK -> User.id
- content
- createdAt
- updatedAt nullable

INDEX(workspaceId, createdAt) - cursor pagination
```

### WorkspaceActivity

```text
WorkspaceActivity
- id UUID PK
- workspaceId FK -> Workspace.id
- actorId nullable FK -> User.id (SetNull on user deletion)
- type (WORKSPACE_CREATED | WORKSPACE_UPDATED | MEMBER_ADDED |
        MEMBER_JOINED | MEMBER_LEFT | MEMBER_REMOVED | ROLE_CHANGED |
        OWNERSHIP_TRANSFERRED)
- metadata JSON
- createdAt

INDEX(workspaceId, createdAt)
```

Append-only workspace event log backing the "shared activity" feed. Rows cascade
with the workspace; the actor is nulled rather than deleted with the user so the
history stays readable.

### DirectConversation

```text
DirectConversation
- id UUID PK
- createdAt
- updatedAt
```

### DirectConversationMember

```text
DirectConversationMember
- id UUID PK
- conversationId FK -> DirectConversation.id
- userId FK -> User.id

UNIQUE(conversationId, userId)
```

### DirectMessage

```text
DirectMessage
- id UUID PK
- conversationId FK -> DirectConversation.id
- senderId FK -> User.id
- content
- createdAt
- updatedAt nullable
```

### PlannerTask

```text
PlannerTask
- id UUID PK
- userId FK -> User.id
- title
- description nullable
- dueDate nullable
- priority
- status
- createdAt
- updatedAt
```

Suggested task status:

```text
TODO
IN_PROGRESS
COMPLETED
```

### Notification

```text
Notification
- id UUID PK
- userId FK -> User.id
- type
- title
- message
- referenceId nullable
- isRead
- createdAt
```

### Tags

Every module shares one tag vocabulary so content is ranked by the implemented
score-based personalization method (`src/personalization/`).

- Canonical storage is a lowercase slug with hyphens: `machinelearning`,
  `web-dev`, `c-project`.
- Content tags (`Discussion.tags`, `Resource.tags`, `Workspace.tags`,
  `MentoringProfile.expertise`) store the bare slug.
- User interests (`User.interest`) store the same slug with a leading `#`
  (`#machinelearning`), matching the documented profile format.
- Input is normalized on write: `#DevOps`, ` Web Dev `, `machine_learning` and
  `UI--UX` become `devops`, `web-dev`, `machine-learning` and `ui-ux`. Duplicates
  are removed while preserving order.
- Limits: at most 5 content tags per item, at most 10 user interests, 24
  characters per slug. Mentors must keep at least one expertise tag.
- Tag arrays are **ordered by centrality**: the first tag describes the item
  most strongly. The personalization scorer applies the positional weight
  `1 / (1 + 0.25 * index)` to it, so clients must not sort tags alphabetically.
- `?tag=` / `?expertise=` filters accept a single slug and are normalized the
  same way; malformed values return 400.
- Array columns have GIN indexes so `has` / `hasSome` filters stay indexed.

#### Personalization scoring

`PersonalizationModule` (in `src/personalization/`) builds a deterministic
`tag -> weight` affinity map per user and ranks list items with it. It depends
only on the global `PrismaService` and the shared tag helpers; feature modules
import it, never the reverse, so there is no dependency cycle and each module
keeps its own filters.

Affinity is built from one bounded read per signal, each `take: 50`, newest
first: explicit `User.interest`, authored `Discussion.tags` / `Resource.tags`,
upvoted and downvoted discussion tags, bookmarked and downloaded resource tags,
joined `Workspace.tags`, and the user's own `MentoringProfile.expertise`.
Activity signals decay with a 30-day half-life and a 0.25 floor; interests do
not decay. Non-positive totals are dropped, positives are normalized so the
strongest tag is `1.0`, and at most 50 tags are kept.

An item scores `0.85 * tagScore + 0.15 * quality`, where `tagScore` is the
positional overlap with the affinity map (capped at `1`) and `quality` is
`x / (x + 1)` over a module-specific engagement count (discussion score and
comments, resource bookmarks and downloads, workspace messages). Ties break on
`createdAt desc`, then `id asc`.

`sort=relevance` is the authenticated default on `GET /discussions`,
`GET /resources`, `GET /workspaces` and `GET /mentors`. It scores a bounded
candidate window of 300 rows in memory, so on that sort `meta.total` is the
window size rather than the table count and `meta.personalized` /
`meta.candidateWindow` are added. Anonymous callers, and authenticated callers
with no positive affinity, fall back to the module's previous default order and
keep the exact count. Every other `sort` value keeps exact SQL ordering and
`total`.

## 5. Important Relationships

```text
User 1 --- N Discussion
User 1 --- N DiscussionComment
Discussion 1 --- N DiscussionComment

User N --- N Discussion (through DiscussionVote)

User 1 --- N Resource
User N --- N Resource (through ResourceBookmark)
User 1 --- N ResourceDownload
Resource 1 --- N ResourceDownload

User 1 --- N PointTransaction

User 1 --- 1 MentoringProfile
User 1 --- N MentoringSlot
User 1 --- N MentoringRequest as mentor
User 1 --- N MentoringRequest as mentee
MentoringRequest 1 --- 1 MentoringWorkspace
MentoringWorkspace 1 --- N MentoringGoal
MentoringWorkspace 1 --- N MentoringSession
MentoringSession 1 --- N MentoringSessionEvent
MentoringWorkspace 1 --- N MentoringReview
MentoringWorkspace 1 --- N MentoringResourceLink
MentoringSession 1 --- N MentoringReview
User 1 --- N MentoringBadge
User 1 --- N MentoringReport
User 1 --- N MentoringBlock

User 1 --- N Workspace as owner
Workspace 1 --- N WorkspaceMember
User 1 --- N WorkspaceMember

Workspace 1 --- N WorkspaceMessage
User 1 --- N WorkspaceMessage

Conversation 1 --- N DirectConversationMember
Conversation 1 --- N DirectMessage
User 1 --- N DirectMessage

User 1 --- N PlannerTask
User 1 --- N Notification
```

## 6. Authentication Architecture

Authentication uses email/password with JWT access tokens. Authentication also support Google OAuth2.

Basic flow:

```text
Register
 -> validate input
 -> hash password
 -> create user
 -> send verification mechanism
 -> user verifies email

Login
 -> validate credentials
 -> issue JWT
 -> client stores session/token according to security design
 -> protected API requests include credentials
```

Forgot-password flow:

```text
Request reset
 -> generate short-lived reset token
 -> send reset mechanism
 -> validate token
 -> hash new password
 -> invalidate/consume reset token
```

Authorization should be implemented through NestJS guards/decorators and role checks where required.

## 7. API Design

Use RESTful routes grouped by feature.

Examples:

```text
POST   /auth/register
POST   /auth/login
POST   /auth/forgot-password
POST   /auth/reset-password
POST   /auth/verify-email

GET    /users/me
PATCH  /users/me

GET    /discussions
POST   /discussions
GET    /discussions/:id
PATCH  /discussions/:id
DELETE /discussions/:id
POST   /discussions/:id/vote
DELETE /discussions/:id/vote

GET    /notifications
PATCH  /notifications/:id/read
PATCH  /notifications/read-all

GET    /resources
POST   /resources
GET    /resources/:id
GET    /resources/:id/download
DELETE /resources/:id

GET    /mentors
GET    /mentors/recommended
GET    /mentors/:userId
GET    /mentors/:userId/availability
POST   /mentoring/profile
GET    /mentoring/profile
PATCH  /mentoring/profile
POST   /mentoring/requests
GET    /mentoring/requests
GET    /mentoring/requests/:id
PATCH  /mentoring/requests/:id
GET    /mentoring/spaces
GET    /mentoring/spaces/:id
POST   /mentoring/spaces/:id/sessions
GET    /mentoring/spaces/:id/sessions
GET    /mentoring/spaces/:id/sessions/:sessionId
POST   /mentoring/spaces/:id/sessions/:sessionId/respond
POST   /mentoring/spaces/:id/sessions/:sessionId/reschedule
POST   /mentoring/spaces/:id/sessions/:sessionId/cancel
PATCH  /mentoring/spaces/:id/sessions/:sessionId
DELETE /mentoring/spaces/:id/sessions/:sessionId
POST   /mentoring/spaces/:id/end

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

GET    /planner/tasks
POST   /planner/tasks
PATCH  /planner/tasks/:id
DELETE /planner/tasks/:id

GET    /notifications
PATCH  /notifications/:id/read
```

## 8. Real-Time Architecture

Socket.IO is used only for real-time communication.

Suggested rooms:

```text
user:{userId}
workspace:{workspaceId}
conversation:{conversationId}
```

Examples of events:

```text
workspace:join
workspace:leave
workspace:message
workspace:message:new
workspace:updated
conversation:message
conversation:message:new
notification:new
```

The server must authorize room membership before allowing a client to join protected workspace/conversation rooms.

## 9. File Handling

Academic resources should not store binary files directly in PostgreSQL. As initial setup, use local file handling on my own machine through folder /upload. After all the initial is done, then proceed with the Cloudflare R2 implementation.

The upload folder is storage-only and must not be exposed as a static directory. Resource files are streamed through `GET /resources/:id/download` so downloads can be authenticated and charged against the point balance.

Recommended separation:

```text
Frontend
  -> Backend upload endpoint
  -> Object/File Storage
  -> Database stores metadata + file URL
```

The exact storage provider can be selected later. The backend should validate:

- MIME type
- file extension
- file size
- authenticated uploader
- resource ownership

## 10. Cross-Cutting Concerns

Implement centrally where possible:

- Global validation pipe
- Exception handling
- Authentication guards
- Role guards
- CORS configuration — one `CORS_ORIGIN` allow-list shared by the HTTP API and
  both Socket.IO namespaces (`common/cors.ts`)
- JWT configuration — one options factory (`auth/jwt.config.ts`) used by
  `AuthModule`, `JwtStrategy` and `SocketModule`, so HTTP and sockets always
  verify with the same secret. Production refuses to boot with the
  `.env.example` placeholder or a secret shorter than 16 characters.
- Configuration/environment management
- Logging
- API documentation
- Rate limiting for sensitive endpoints
- Consistent API response/error format

## 11. MVP Priority

### Priority 1 — Foundation

- Authentication
- Role-Based Access Permission
- User profile
- PostgreSQL/Prisma
- Global validation
- Authorization

### Priority 2 — Core Academic Features

- Discussions
- Resources
- Mentoring

### Priority 3 — Collaboration

- Workspaces
- Workspace membership
- Real-time workspace messaging
- Direct messaging

### Priority 4 — Productivity

- Planner
- Notifications

### Priority 5 — Enhancement

- Recommendation system
- Custom pipeline using SHA-256 for detecting exact file duplicate (level 1)
- Custom pipeline using Canonical Text Hash for detecting same document with minor changes (level 2)
- Custom pipeline using TF-IDF + Cosine Similarity for detecting very similar document with additional/changed text (level 3)
- Semantic search
- Advanced analytics

Do not implement AI/ML before the core transactional system is stable.
