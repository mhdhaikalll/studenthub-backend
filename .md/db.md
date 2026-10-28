# Database Design - Student Community Web Application

Derived directly from `prisma/schema.prisma` (31 models, 18 enums) and the migrations in
`prisma/migrations/`. PostgreSQL with Prisma Migrate.

Related documents: `03-system-design.md` (narrative design), `endpoints.md` (API surface),
`diagrams.md` (use case and activity diagrams).

## 1. Conventions

| Convention | Rule |
|---|---|
| Primary keys | `String @id @default(uuid())` on every table |
| Timestamps | `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt` (only where the row is mutable) |
| Soft state | `isActive` / `isHidden` / `isLocked` booleans instead of row deletion where history matters |
| Cascades | Content owned by a user cascades (`onDelete: Cascade`); audit actors are `SetNull` so history survives |
| Arrays | PostgreSQL native `String[]`; tag arrays are GIN-indexed |
| Cross-module links | `MentoringResourceLink.resourceId` and `Notification.referenceId` are plain columns without FK, so modules stay decoupled |
| Enums | Prisma enums map to PostgreSQL enums. Adding values is safe; removing them is not, so retired values stay reserved |

Model inventory (31): `User`, `EmailVerificationToken`, `PasswordResetToken`, `Discussion`,
`DiscussionComment`, `DiscussionVote`, `Resource`, `ResourceDownload`, `PointTransaction`,
`ResourceBookmark`, `MentoringProfile`, `MentoringSlot`, `MentoringRequest`,
`MentoringWorkspace`, `MentoringGoal`, `MentoringSession`, `MentoringSessionEvent`,
`MentoringReview`, `MentoringBadge`, `MentoringReport`, `MentoringBlock`,
`MentoringResourceLink`, `Workspace`, `WorkspaceMember`, `WorkspaceMessage`,
`WorkspaceActivity`, `DirectConversation`, `DirectConversationMember`, `DirectMessage`,
`PlannerTask`, `Notification`.

## 2. Full ERD

```mermaid
erDiagram
    %% ---------------- Identity ----------------
    User ||--o| EmailVerificationToken : "verifies"
    User ||--o| PasswordResetToken : "resets"
    User ||--o{ Notification : "receives"
    User ||--o{ PlannerTask : "plans"
    User ||--o{ PointTransaction : "earns"

    %% ---------------- Discussions ----------------
    User ||--o{ Discussion : "authors"
    User ||--o{ DiscussionComment : "writes"
    User ||--o{ DiscussionVote : "casts"
    Discussion ||--o{ DiscussionComment : "has"
    Discussion ||--o{ DiscussionVote : "receives"

    %% ---------------- Resources and points ----------------
    User ||--o{ Resource : "uploads"
    User ||--o{ ResourceBookmark : "bookmarks"
    User ||--o{ ResourceDownload : "downloads"
    Resource ||--o{ ResourceBookmark : "bookmarked_by"
    Resource ||--o{ ResourceDownload : "entitles"

    %% ---------------- Mentoring profile ----------------
    User ||--o| MentoringProfile : "mentor profile"
    User ||--o{ MentoringSlot : "declares"

    %% ---------------- Mentoring request ----------------
    User ||--o{ MentoringRequest : "requests as mentor"
    User ||--o{ MentoringRequest : "requests as mentee"
    MentoringRequest ||--o| MentoringWorkspace : "opens"

    %% ---------------- Mentoring program ----------------
    User ||--o{ MentoringWorkspace : "mentors"
    User ||--o{ MentoringWorkspace : "is mentored"
    MentoringWorkspace ||--o{ MentoringGoal : "tracks"
    MentoringWorkspace ||--o{ MentoringSession : "schedules"
    MentoringWorkspace ||--o{ MentoringReview : "collects"
    MentoringWorkspace ||--o{ MentoringResourceLink : "shares"

    %% ---------------- Mentoring session ----------------
    User ||--o{ MentoringSession : "attends as mentor"
    User ||--o{ MentoringSession : "attends as mentee"
    MentoringSession ||--o{ MentoringSessionEvent : "audited_by"
    MentoringSession ||--o{ MentoringReview : "rated_by"
    User ||--o{ MentoringSessionEvent : "acts_in"

    %% ---------------- Trust and safety ----------------
    User ||--o{ MentoringBadge : "earns"
    User ||--o{ MentoringReport : "files"
    User ||--o{ MentoringReport : "is reported in"
    User ||--o{ MentoringBlock : "blocks"
    User ||--o{ MentoringBlock : "is blocked by"

    %% ---------------- Workspaces and chat ----------------
    User ||--o{ Workspace : "owns"
    Workspace ||--o{ WorkspaceMember : "has"
    User ||--o{ WorkspaceMember : "joins"
    Workspace ||--o{ WorkspaceMessage : "contains"
    User ||--o{ WorkspaceMessage : "sends"
    Workspace ||--o{ WorkspaceActivity : "logs"
    User ||--o{ WorkspaceActivity : "triggers"

    %% ---------------- Direct messaging ----------------
    DirectConversation ||--o{ DirectConversationMember : "has"
    User ||--o{ DirectConversationMember : "participates in"
    DirectConversation ||--o{ DirectMessage : "contains"
    User ||--o{ DirectMessage : "sends"

    %% ---------------- Key attributes ----------------
    User {
        string id PK
        string email UK
        string studentId UK
        string passwordHash "nullable, OAuth ready"
        string role "STUDENT or ADMIN"
        boolean isEmailVerified
        int points "denormalized balance"
        string interest "array"
    }

    Discussion {
        string id PK
        string authorId FK
        string title
        string category
        string courseCode "nullable"
        boolean isHidden "admin moderation"
        int score "denormalized vote sum"
        int commentCount "denormalized visible count"
    }

    DiscussionVote {
        string id PK
        string discussionId FK
        string userId FK
        int value "plus or minus one"
    }

    DiscussionComment {
        string id PK
        string discussionId FK
        string authorId FK
        string content "2 to 5000 chars"
        boolean isHidden "admin moderation"
    }

    Resource {
        string id PK
        string uploaderId FK
        string fileKey "storage key"
        string checksumSha256 "level 1 duplicate"
        string canonicalHash "level 2 near duplicate"
        string extractedText "level 3 TF-IDF corpus"
    }

    ResourceDownload {
        string id PK
        string userId FK
        string resourceId FK
        int pointsCharged "entitlement and receipt"
    }

    ResourceBookmark {
        string id PK
        string resourceId FK
        string userId FK
        datetime createdAt "saved-at ordering"
    }

    PointTransaction {
        string id PK
        string userId FK
        string type "WELCOME UPLOAD_REWARD DOWNLOAD ADJUSTMENT"
        int amount
        int balanceAfter
        string checksumSha256 "unique per user when set"
    }

    MentoringProfile {
        string id PK
        string userId FK "unique"
        int maxMentees "default 3, hard cap 3"
        float ratingAvg "denormalized"
        int sessionsHeld "denormalized"
        int completedMentorships "denormalized"
        float responseHoursTotal "denormalized"
    }

    MentoringSlot {
        string id PK
        string userId FK
        int weekday "0 Sunday to 6 Saturday"
        string startTime "HH:mm"
        string endTime "HH:mm"
    }

    MentoringRequest {
        string id PK
        string mentorId FK
        string menteeId FK
        string status "PENDING to EXPIRED"
        string decisionReason "nullable"
        string suggestedMentorId "nullable"
        datetime expiresAt "createdAt plus 7 days"
    }

    MentoringWorkspace {
        string id PK
        string requestId FK "unique"
        string mentorId FK
        string menteeId FK
        string status "ACTIVE COMPLETED"
        string workspaceId "unique, chat delegation"
    }

    MentoringGoal {
        string id PK
        string workspaceId FK
        int target
        int progress
        boolean isAchieved
    }

    MentoringSession {
        string id PK
        string workspaceId FK
        string mentorId FK
        string menteeId FK
        datetime scheduledAt "UTC instant"
        int durationMinutes
        string status "PROPOSED to EXPIRED"
        string proposedById "consent guard"
        datetime pendingScheduledAt "reschedule snapshot"
        datetime reminded24At "sweep idempotency"
        datetime reminded1hAt "sweep idempotency"
    }

    MentoringSessionEvent {
        string id PK
        string sessionId FK
        string actorId FK "nullable means system"
        string type "PROPOSED to REMINDER_SENT"
        datetime fromScheduledAt
        datetime toScheduledAt
    }

    MentoringReview {
        string id PK
        string workspaceId FK
        string sessionId FK "nullable"
        string kind "SESSION or COMPLETION"
        int rating "1 to 5"
    }

    MentoringBadge {
        string id PK
        string userId FK
        string code "unique per user"
        string audience "MENTOR or MENTEE"
    }

    MentoringReport {
        string id PK
        string reporterId FK
        string targetUserId FK
        string workspaceId "plain, no FK"
        string status "PENDING to ACTIONED"
        string reviewedById "plain, admin actor"
    }

    MentoringBlock {
        string id PK
        string userId FK
        string blockedUserId FK
    }

    MentoringResourceLink {
        string id PK
        string workspaceId FK
        string resourceId "plain, no FK"
        string addedById "plain"
    }

    Workspace {
        string id PK
        string ownerId FK
        string visibility "PUBLIC or PRIVATE"
        boolean isLocked "freezes messaging"
    }

    WorkspaceMember {
        string id PK
        string workspaceId FK
        string userId FK
        string role "OWNER ADMIN MEMBER"
    }

    WorkspaceMessage {
        string id PK
        string workspaceId FK
        string senderId FK
        string content "at most 4000 chars"
    }

    WorkspaceActivity {
        string id PK
        string workspaceId FK
        string actorId FK "nullable, SetNull"
        string type "WORKSPACE_CREATED onward"
        json metadata
    }

    DirectConversation {
        string id PK
    }

    DirectConversationMember {
        string id PK
        string conversationId FK
        string userId FK
    }

    DirectMessage {
        string id PK
        string conversationId FK
        string senderId FK
    }

    PlannerTask {
        string id PK
        string userId FK
        string priority "LOW MEDIUM HIGH"
        string status "TODO IN_PROGRESS COMPLETED"
        datetime dueDate "nullable"
    }

    Notification {
        string id PK
        string userId FK
        string type "13 values"
        string referenceId "plain, module agnostic"
        boolean isRead
    }

    EmailVerificationToken {
        string id PK
        string userId FK "unique"
        string token "unique"
        datetime expiresAt
        datetime consumedAt "nullable"
    }

    PasswordResetToken {
        string id PK
        string userId FK "unique"
        string token "unique"
        datetime expiresAt
        datetime consumedAt "nullable"
    }
```

## 3. Domain close-ups

### 3.1 Identity and tokens

```mermaid
erDiagram
    User ||--o| EmailVerificationToken : "1 to 0..1"
    User ||--o| PasswordResetToken : "1 to 0..1"
    User {
        string id PK
        string email UK
        string studentId UK
        string passwordHash "nullable"
        boolean isEmailVerified "login gate"
    }
    EmailVerificationToken {
        string token UK
        datetime expiresAt "24 hours"
        datetime consumedAt "single use"
    }
    PasswordResetToken {
        string token UK
        datetime expiresAt "15 minutes"
        datetime consumedAt "single use"
    }
```

Each token table is unique on `userId`, so issuing a token deletes the previous one and
only one can ever be live. `consumedAt` is the single-use marker; both the HTTP strategy
and the socket auth service reject an unverified user.

### 3.2 Mentoring aggregate

```mermaid
erDiagram
    MentoringProfile ||--o{ MentoringSlot : "declares"
    MentoringRequest ||--|| MentoringWorkspace : "accepted into"
    MentoringWorkspace ||--o{ MentoringGoal : "has"
    MentoringWorkspace ||--o{ MentoringSession : "has"
    MentoringSession ||--o{ MentoringSessionEvent : "logs"
    MentoringSession ||--o{ MentoringReview : "receives"
    MentoringWorkspace ||--o{ MentoringReview : "receives"
    MentoringWorkspace ||--o{ MentoringResourceLink : "links"

    MentoringRequest {
        string status "PENDING ACCEPTED REJECTED CANCELLED COMPLETED EXPIRED"
    }
    MentoringWorkspace {
        string status "ACTIVE or COMPLETED"
        string workspaceId "chat delegation"
    }
    MentoringSession {
        string status "PROPOSED SCHEDULED COMPLETED CANCELLED DECLINED EXPIRED"
        string proposedById "who must not confirm"
        string pendingProposedById "reschedule proposer"
    }
```

Two lifecycles stay separate:

- Request: `PENDING -> ACCEPTED -> COMPLETED`, with `REJECTED`, `CANCELLED`, `EXPIRED` as
  terminal branches. `Request 1 - 1 Workspace` because a program only starts from an
  accepted request and `requestId` is unique.
- Session: `PROPOSED -> SCHEDULED -> COMPLETED`, with `DECLINED`, `EXPIRED`, `CANCELLED`.
  Consent is data: `proposedById` plus `MentoringSessionEvent` make the history
  reconstructable, and the `pending*` columns hold a reschedule awaiting a decision.

`MentoringWorkspace.workspaceId` is unique and nullable: it is the bridge to the existing
chat module, and uniqueness prevents two chats for one program.

### 3.3 Resources, points and entitlements

```mermaid
erDiagram
    User ||--o{ Resource : uploads
    User ||--o{ PointTransaction : owns
    Resource ||--o{ ResourceBookmark : "bookmarked"
    Resource ||--o{ ResourceDownload : "downloaded"
    ResourceDownload }o--|| User : "payer"
    ResourceDownload }o--|| Resource : "entitlement"
```

`ResourceDownload` is both an entitlement (`UNIQUE(userId, resourceId)`, so a user pays
once) and a receipt (`pointsCharged`). `PointTransaction` is the append-only ledger;
`User.points` is the denormalized balance maintained by the raw-SQL upsert in
`PointsService`.

### 3.4 Workspaces and chat

```mermaid
erDiagram
    Workspace ||--o{ WorkspaceMember : "has"
    Workspace ||--o{ WorkspaceMessage : "contains"
    Workspace ||--o{ WorkspaceActivity : "logs"
    Workspace }o--|| User : "owner"
    WorkspaceMember }o--|| User : "is"
    WorkspaceMessage }o--|| User : "sender"
```

`Workspace.ownerId` and a `WorkspaceMember` row with role `OWNER` both exist. The column is
the fast authorization path; the row keeps the roster uniform so every member can be
listed and ordered by role. Ownership transfer updates both in one transaction.

### 3.5 Direct messaging and planner

```mermaid
erDiagram
    DirectConversation ||--o{ DirectConversationMember : "has"
    DirectConversation ||--o{ DirectMessage : "contains"
    DirectMessage }o--|| User : "sender"
    PlannerTask }o--|| User : "owner"
```

`DirectConversation`, `DirectMessage` and `PlannerTask` are schema-only: no controller or
service reads them yet. They are modelled so the features can be added without a
migration.

## 4. Table reference

Legend: PK primary key, FK foreign key, UK unique, IX indexed.

### 4.1 User

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | String | PK | uuid |
| `email` | String | UK | lower-cased on register |
| `passwordHash` | String? | | null allows future OAuth-only accounts |
| `fullName` | String | | |
| `studentId` | String | UK | |
| `program` | String | | |
| `yearOfStudy` | Int | | |
| `bio` | String? | | |
| `avatarUrl` | String? | | |
| `interest` | String[] | default empty | feeds affinity ranking |
| `role` | `Role` | default `STUDENT` | `STUDENT` or `ADMIN` |
| `isEmailVerified` | Boolean | default false | login and socket gate |
| `points` | Int | default 3 | balance mirror of the ledger |
| `createdAt` / `updatedAt` | DateTime | | |

Indexes: `email` (IX and UK), `studentId` UK.

### 4.2 Auth tokens

| Table | Columns | Constraints |
|---|---|---|
| `EmailVerificationToken` | `id`, `token`, `userId`, `expiresAt`, `createdAt`, `consumedAt` | `token` UK, `userId` UK, cascade on user |
| `PasswordResetToken` | same shape | `token` UK, `userId` UK, cascade on user |

### 4.3 Discussion cluster

| Table | Key columns | Constraints |
|---|---|---|
| `Discussion` | `authorId`, `title`, `content`, `category`, `courseCode?`, `tags[]`, `isHidden`, `score`, `commentCount` | IX `authorId`, `category`, `courseCode`, `score`; GIN `tags` |
| `DiscussionComment` | `discussionId`, `authorId`, `content`, `isHidden` | IX both FKs, cascade |
| `DiscussionVote` | `discussionId`, `userId`, `value` (plus or minus one) | UK(`discussionId`,`userId`) |

`score` and `commentCount` are denormalized so the feed sorts and renders badges without
aggregating. Both are recomputed inside a transaction whenever votes or visible comments
change.

### 4.4 Resource cluster

| Table | Key columns | Constraints |
|---|---|---|
| `Resource` | `uploaderId`, `title`, `fileUrl`, `fileKey`, `fileName`, `fileType`, `fileSize`, `checksumSha256`, `canonicalHash?`, `extractedText?`, `courseCode?`, `category`, `tags[]` | IX `uploaderId`, `category`, `courseCode`, `fileType`, `checksumSha256`; GIN `tags` |
| `ResourceBookmark` | `resourceId`, `userId` | UK(`resourceId`,`userId`) |
| `ResourceDownload` | `userId`, `resourceId`, `pointsCharged` | UK(`userId`,`resourceId`), IX `resourceId` |
| `PointTransaction` | `userId`, `type`, `amount`, `balanceAfter`, `resourceId?`, `checksumSha256?` | UK(`userId`,`checksumSha256`), IX (`userId`,`createdAt`) |

Three duplicate-detection columns back the upload pipeline: `checksumSha256` (exact bytes),
`canonicalHash` (same text after normalisation), `extractedText` (TF-IDF similarity). The
unique index on the ledger is what makes the upload reward fire once per file per user;
PostgreSQL treats NULL as distinct, so welcome, download and adjustment rows are
unaffected.

### 4.5 Mentoring cluster

| Table | Key columns | Constraints |
|---|---|---|
| `MentoringProfile` | `userId` UK, `expertise[]`, `description`, `availability`, `level`, `courseCodes[]`, `maxMentees`, `isActive`, `ratingAvg`, `ratingCount`, `sessionsHeld`, `completedMentorships`, `responseCount`, `responseHoursTotal` | GIN `expertise`, GIN `courseCodes`, IX `level` |
| `MentoringSlot` | `userId`, `weekday`, `startTime`, `endTime` | UK(`userId`,`weekday`,`startTime`), IX `userId` |
| `MentoringRequest` | `mentorId`, `menteeId`, `message`, `topic?`, `courseCode?`, `status`, `decisionReason?`, `suggestedMentorId?`, `respondedAt?`, `expiresAt` | IX (`mentorId`,`status`), (`menteeId`,`status`), (`status`,`expiresAt`); partial UK(`mentorId`,`menteeId`) WHERE status IN (PENDING, ACCEPTED) |
| `MentoringWorkspace` | `requestId` UK, `mentorId`, `menteeId`, `status`, `title`, `goalSummary?`, `workspaceId` UK, `startedAt`, `endedAt?`, `endedById?`, `endReason?` | IX (`mentorId`,`status`), (`menteeId`,`status`) |
| `MentoringGoal` | `workspaceId`, `title`, `description?`, `target`, `progress`, `isAchieved`, `completedAt?` | IX `workspaceId` |
| `MentoringSession` | see 4.6 | |
| `MentoringSessionEvent` | see 4.6 | |
| `MentoringReview` | `workspaceId`, `sessionId?`, `authorId`, `targetId`, `kind`, `rating`, `comment?` | UK(`sessionId`,`authorId`), UK(`workspaceId`,`authorId`,`kind`), IX `targetId` |
| `MentoringBadge` | `userId`, `code`, `audience`, `label`, `description`, `awardedAt` | UK(`userId`,`code`), IX `userId` |
| `MentoringReport` | `reporterId`, `targetUserId`, `workspaceId?`, `sessionId?`, `reason`, `details`, `status`, `reviewedById?`, `reviewedAt?`, `adminNote?` | IX (`status`,`createdAt`), `targetUserId` |
| `MentoringBlock` | `userId`, `blockedUserId` | UK(`userId`,`blockedUserId`), IX `blockedUserId` |
| `MentoringResourceLink` | `workspaceId`, `resourceId`, `addedById` | UK(`workspaceId`,`resourceId`), IX `resourceId` |

The partial unique index on `MentoringRequest` is the race-free guard against duplicate
open requests; the service-level capacity and cooldown checks are advisory because two
concurrent requests could both pass them.

The two unique indexes on `MentoringReview` encode business rules directly: one rating per
person per session, and one final review per person per program.

### 4.6 MentoringSession and MentoringSessionEvent

| `MentoringSession` column | Type | Notes |
|---|---|---|
| `id` | String PK | |
| `workspaceId`, `mentorId`, `menteeId` | String FK | participants denormalized for calendar queries |
| `title` | String | |
| `topic` | String? | |
| `scheduledAt` | DateTime | UTC instant; slots are local wall clock |
| `durationMinutes` | Int | default 60, DTO bound 15 to 480 |
| `mode` | `MentoringSessionMode` | `ONLINE` or `IN_PERSON` |
| `location` | String? | meeting link or room |
| `status` | `MentoringSessionStatus` | default `PROPOSED` |
| `notes` | String? | |
| `completedAt` | DateTime? | set on completion |
| `proposedById` | String? | the participant who must not confirm |
| `declineReason` | String? | also holds the cancel reason |
| `pendingScheduledAt` | DateTime? | reschedule awaiting a decision |
| `pendingDurationMinutes` | Int? | |
| `pendingProposedById` | String? | |
| `pendingReason` | String? | |
| `reminded24At` / `reminded1hAt` | DateTime? | claim markers for the hourly sweep |

Indexes: (`workspaceId`,`scheduledAt`), (`mentorId`,`scheduledAt`),
(`menteeId`,`scheduledAt`), (`status`,`scheduledAt`).

| `MentoringSessionEvent` column | Type | Notes |
|---|---|---|
| `id` | String PK | |
| `sessionId` | String FK | cascade |
| `workspaceId` | String | copied so the timeline is queryable per program |
| `actorId` | String? FK | `SetNull`, null for system transitions |
| `type` | `MentoringSessionEventType` | 10 values |
| `fromScheduledAt` / `toScheduledAt` | DateTime? | the move a reschedule represents |
| `reason` | String? | decline, cancel or reschedule text |
| `createdAt` | DateTime | |

Indexes: (`sessionId`,`createdAt`) for the timeline read, `workspaceId` for moderation.

The `pending*` design is the key trick: the live `scheduledAt` is never touched while a
reschedule is pending, so declining needs no undo, it only clears the snapshot.

### 4.7 Workspace cluster

| Table | Key columns | Constraints |
|---|---|---|
| `Workspace` | `ownerId`, `name`, `description`, `courseCode?`, `visibility`, `isLocked`, `tags[]` | IX `ownerId`, `visibility`; GIN `tags` |
| `WorkspaceMember` | `workspaceId`, `userId`, `role`, `joinedAt` | UK(`workspaceId`,`userId`), IX `userId` |
| `WorkspaceMessage` | `workspaceId`, `senderId`, `content`, `updatedAt?` | IX (`workspaceId`,`createdAt`) for cursor pagination, `senderId` |
| `WorkspaceActivity` | `workspaceId`, `actorId?`, `type`, `metadata Json` | IX (`workspaceId`,`createdAt`), `actorId` |

`WorkspaceActivity.metadata` is untyped JSON on purpose: each activity type carries
different fields (`{userId, role}`, `{from, to}`, `{fields}`), and a column per event type
would bloat the table for a log nobody filters by field.

### 4.8 Direct messaging, planner, notifications

| Table | Key columns | Constraints |
|---|---|---|
| `DirectConversation` | `createdAt`, `updatedAt` | |
| `DirectConversationMember` | `conversationId`, `userId`, `joinedAt` | UK(`conversationId`,`userId`), IX `userId` |
| `DirectMessage` | `conversationId`, `senderId`, `content` | IX `conversationId`, `senderId` |
| `PlannerTask` | `userId`, `title`, `description?`, `dueDate?`, `priority`, `status` | IX `userId`, `dueDate` |
| `Notification` | `userId`, `type`, `title`, `message`, `referenceId?`, `isRead` | IX (`userId`,`isRead`) |

`Notification` has no FK on `referenceId` because the same column points at a discussion, a
mentoring request, a report or a workspace depending on `type`. The client switches on
`type` to know how to open it.

## 5. Enum reference

| Enum | Values |
|---|---|
| `Role` | `STUDENT`, `ADMIN` |
| `MentoringRequestStatus` | `PENDING`, `ACCEPTED`, `REJECTED`, `CANCELLED`, `COMPLETED`, `EXPIRED` |
| `MentoringLevel` | `BEGINNER`, `INTERMEDIATE`, `ADVANCED` |
| `MentoringWorkspaceStatus` | `ACTIVE`, `COMPLETED`, `ENDED` (reserved, never written) |
| `MentoringSessionMode` | `ONLINE`, `IN_PERSON` |
| `MentoringSessionStatus` | `PROPOSED`, `SCHEDULED`, `COMPLETED`, `CANCELLED`, `DECLINED`, `EXPIRED` |
| `MentoringSessionEventType` | `PROPOSED`, `CONFIRMED`, `RESCHEDULE_PROPOSED`, `RESCHEDULE_CONFIRMED`, `RESCHEDULE_DECLINED`, `DECLINED`, `CANCELLED`, `COMPLETED`, `EXPIRED`, `REMINDER_SENT` |
| `MentoringReviewKind` | `SESSION`, `COMPLETION` |
| `MentoringReportReason` | `HARASSMENT`, `NO_SHOW`, `INAPPROPRIATE_CONTENT`, `ABUSE`, `SPAM`, `OTHER` |
| `MentoringReportStatus` | `PENDING`, `REVIEWED`, `DISMISSED`, `ACTIONED` |
| `MentoringBadgeAudience` | `MENTOR`, `MENTEE` |
| `WorkspaceVisibility` | `PUBLIC`, `PRIVATE` |
| `WorkspaceRole` | `OWNER`, `ADMIN`, `MEMBER` (ranked OWNER > ADMIN > MEMBER) |
| `WorkspaceActivityType` | `WORKSPACE_CREATED`, `WORKSPACE_UPDATED`, `MEMBER_ADDED`, `MEMBER_JOINED`, `MEMBER_LEFT`, `MEMBER_REMOVED`, `ROLE_CHANGED`, `OWNERSHIP_TRANSFERRED` |
| `TaskStatus` | `TODO`, `IN_PROGRESS`, `COMPLETED` |
| `TaskPriority` | `LOW`, `MEDIUM`, `HIGH` |
| `PointTransactionType` | `WELCOME`, `UPLOAD_REWARD`, `DOWNLOAD`, `ADJUSTMENT` |
| `NotificationType` | `DISCUSSION_COMMENT`, `MENTORING_REQUEST`, `MENTORING_DECISION`, `MENTORING_SESSION`, `MENTORING_CLOSED`, `MENTORING_BADGE`, `MENTORING_SUGGESTION`, `MENTORING_REPORT`, `WORKSPACE_INVITATION`, `WORKSPACE_ACTIVITY`, `DIRECT_MESSAGE`, `PLANNER_REMINDER`, `SYSTEM` |

`MentoringWorkspaceStatus.ENDED` is kept for compatibility, but the codebase only writes
`ACTIVE` then `COMPLETED`, and the list filter no longer accepts it. Dropping a PostgreSQL
enum value requires recreating the type, which is not worth the risk for a value nothing
writes.

## 6. State machines encoded in the data

### 6.1 Mentoring request

```text
PENDING --accept--> ACCEPTED --complete--> COMPLETED
   |                    |
   |--decline--> REJECTED
   |--cancel---> CANCELLED
   |--expire---> EXPIRED        (expiresAt, system only)
```

`ACCEPTED` creates the `MentoringWorkspace` (1:1 via `requestId`) and its chat.
`COMPLETED` also closes the workspace through `endFromRequest`, so the mentor's capacity is
released.

### 6.2 Mentoring program

```text
ACTIVE --end (either side) or request completed--> COMPLETED
```

Closure stamps `endedAt`, `endedById`, `endReason`, increments
`MentoringProfile.completedMentorships` and unlocks `COMPLETION` reviews.

### 6.3 Mentoring session

```text
(create) --> PROPOSED --confirm--> SCHEDULED --complete--> COMPLETED
                |                      |
                |--decline--> DECLINED |--cancel--> CANCELLED
                |--withdraw-> CANCELLED
                |--expire---> EXPIRED
```

A reschedule never changes the status: it sets the `pending*` snapshot, confirming copies
the snapshot into `scheduledAt` and `durationMinutes`, declining clears it. Every
transition writes one `MentoringSessionEvent`.

### 6.4 Planner task

```text
TODO --> IN_PROGRESS --> COMPLETED
```

Schema-only at present: no controller or service exists yet.

## 7. Referential-integrity rules

| Rule | Where enforced |
|---|---|
| One mentor profile per user | `MentoringProfile.userId @unique` |
| One open request per mentor and mentee pair | partial unique index in migration `20261024120000` |
| One workspace per request | `MentoringWorkspace.requestId @unique` |
| One chat workspace per program | `MentoringWorkspace.workspaceId @unique` |
| One rating per person per session | `MentoringReview @@unique([sessionId, authorId])` |
| One final review per person per program | `MentoringReview @@unique([workspaceId, authorId, kind])` |
| One badge per code per user | `MentoringBadge @@unique([userId, code])` |
| One block per direction | `MentoringBlock @@unique([userId, blockedUserId])` |
| Pay once per resource | `ResourceDownload @@unique([userId, resourceId])` |
| Reward once per file per user | `PointTransaction @@unique([userId, checksumSha256])` |
| One membership per user per workspace | `WorkspaceMember @@unique([workspaceId, userId])` |
| One slot per weekday and start | `MentoringSlot @@unique([userId, weekday, startTime])` |
| Chat history survives member removal | `WorkspaceMessage` has no membership FK |
| Moderation history survives actor deletion | `WorkspaceActivity.actorId` and `MentoringSessionEvent.actorId` use `SetNull` |

## 8. Migration history

| Migration | Purpose |
|---|---|
| `20261006062419_init` | Base schema: users, auth tokens, discussions, resources, workspaces, chat, planner, notifications |
| `20261022170000_resource_points` | `PointTransaction`, `ResourceDownload`, checksums, unique ledgers |
| `20261022180000_discussion_counters` | Denormalized `score` and `commentCount` |
| `20261023160000_tag_normalization` | Canonical tag slugs and GIN indexes on tag arrays |
| `20261023161500_tag_normalization_mentoring` | GIN index on `MentoringProfile.expertise` |
| `20261024120000_mentoring_overhaul` | Profile, slot, request, workspace, goal, session, review, badge, report, block, resource link; partial unique open-pair index |
| `20261028150000_mentoring_session_lifecycle` | `PROPOSED`, `DECLINED`, `EXPIRED`, `MentoringSessionEvent`, `pending*` and reminder columns, backfill of existing scheduled sessions |

The lifecycle migration is safe inside Prisma's transaction: it adds enum values with
`ALTER TYPE ... ADD VALUE` but never uses a newly added value in the same script, and the
backfill only writes the pre-existing `SCHEDULED` value.

## 9. Indexing rationale

| Access pattern | Index used |
|---|---|
| Discussion feed sorted by score or recency | `Discussion.score`, `authorId`, `category` |
| Filter by tag | GIN on `Discussion.tags`, `Resource.tags`, `Workspace.tags` |
| Resource duplicate scan on upload | `Resource.checksumSha256`, then `canonicalHash` |
| Mentor discovery by expertise or course | GIN on `MentoringProfile.expertise`, `courseCodes` |
| Pending request queue | `MentoringRequest(status, expiresAt)` |
| Mentor capacity count | `MentoringWorkspace(mentorId, status)` |
| Upcoming sessions for one program | `MentoringSession(workspaceId, scheduledAt)` |
| Conflict check across a mentor calendar | `MentoringSession(mentorId, scheduledAt)` |
| Sweep for reminders and expiring proposals | `MentoringSession(status, scheduledAt)` |
| Session timeline read | `MentoringSessionEvent(sessionId, createdAt)` |
| Chat history pagination | `WorkspaceMessage(workspaceId, createdAt)` |
| Unread notification badge | `Notification(userId, isRead)` |

Personalized `relevance` sorting deliberately does not use an index: it reads a bounded
candidate window (300 rows) and scores in memory, which is why those responses declare
`meta.total` as the window size and set `meta.personalized`.
