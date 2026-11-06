# Database Design - Student Community Web Application

Derived directly from `prisma/schema.prisma` (31 models, 19 enums) and the single migration in
`prisma/migrations/20261029000000_init`. PostgreSQL with Prisma Migrate.

Related documents: `03-system-design.md` (narrative design), `endpoints.md` (API surface),
`diagrams.md` (use case and activity diagrams).

## 1. Conventions

| Convention | Rule |
|---|---|
| Primary keys | `String @id @default(uuid())` on every table |
| Timestamps | `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt` (only where the row is mutable) |
| Soft state | `isActive` / `isHidden` / `isLocked` booleans instead of row deletion where history matters |
| Cascades | Content owned by a user cascades (`onDelete: Cascade`); audit actors are `SetNull` so history survives |
| Arrays | PostgreSQL native `String[]`. No GIN index exists in the committed migration; array filters (`has` / `hasSome`) are sequential scans today |
| Cross-module links | `MentoringResourceLink.resourceId` and `Notification.referenceId` are plain columns without FK, so modules stay decoupled |
| Enums | Prisma enums map to PostgreSQL enums. Adding values is safe; removing them is not, so retired values stay reserved |

Model inventory (31): `User`, `EmailVerificationToken`, `PasswordResetToken`, `Discussion`,
`DiscussionComment`, `DiscussionVote`, `Resource`, `ResourceDownload`, `PointTransaction`,
`ResourceBookmark`, `MentoringProfile`, `MentoringSlot`, `MentoringRequest`,
`MentoringWorkspace`, `MentoringGoal`, `MentoringSession`, `MentoringSessionEvent`,
`MentoringReview`, `MentoringBadge`, `MentoringBlock`,
`MentoringResourceLink`, `Workspace`, `WorkspaceMember`, `WorkspaceMessage`,
`WorkspaceActivity`, `DirectConversation`, `DirectConversationMember`, `DirectMessage`,
`PlannerTask`, `Notification`, `Report`.

## 2. Full ERD

Generated 1:1 from `prisma/schema.prisma`: one entity per model, every scalar and enum field
in schema order, and one relationship line per `@relation`. Field key markers: `PK` = `@id`,
`FK` = the field appears in a `@relation(fields: [...])`, `UK` = `@unique`. Optional fields
carry `?`; array fields carry `[]`. Index definitions and `@@unique` constraints are not drawn
here, they are listed in §7 and §9.

```mermaid
erDiagram
    %% ---------------- Identity ----------------
    User ||--o| EmailVerificationToken : "verifies"
    User ||--o| PasswordResetToken : "resets"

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
    User ||--o{ PointTransaction : "earns"
    Resource ||--o{ ResourceBookmark : "bookmarked_by"
    Resource ||--o{ ResourceDownload : "entitles"
    Resource |o--o{ PointTransaction : "referenced_by"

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
    MentoringSession |o--o{ MentoringReview : "rated_by"
    User |o--o{ MentoringSessionEvent : "acts_in"
    User ||--o{ MentoringReview : "authors"
    User ||--o{ MentoringReview : "is rated in"

    %% ---------------- Trust and safety ----------------
    User ||--o{ MentoringBadge : "earns"
    User ||--o{ MentoringBlock : "blocks"
    User ||--o{ MentoringBlock : "is blocked by"

    %% ---------------- Workspaces and chat ----------------
    User ||--o{ Workspace : "owns"
    Workspace ||--o{ WorkspaceMember : "has"
    User ||--o{ WorkspaceMember : "joins"
    Workspace ||--o{ WorkspaceMessage : "contains"
    User ||--o{ WorkspaceMessage : "sends"
    Workspace ||--o{ WorkspaceActivity : "logs"
    User |o--o{ WorkspaceActivity : "triggers"

    %% ---------------- Direct messaging ----------------
    DirectConversation ||--o{ DirectConversationMember : "has"
    User ||--o{ DirectConversationMember : "participates in"
    DirectConversation ||--o{ DirectMessage : "contains"
    User ||--o{ DirectMessage : "sends"

    %% ---------------- Productivity ----------------
    User ||--o{ PlannerTask : "plans"
    User ||--o{ Notification : "receives"

    %% ---------------- Attributes ----------------
    User {
        String id PK
        String email UK
        String? passwordHash
        String fullName
        String studentId UK
        String program
        Int yearOfStudy
        String? bio
        String? avatarUrl
        String[] interest
        Role role
        Boolean isEmailVerified
        Int tokenVersion
        Int points
        DateTime createdAt
        DateTime updatedAt
    }

    EmailVerificationToken {
        String id PK
        String token UK
        String userId FK, UK
        DateTime expiresAt
        DateTime createdAt
        DateTime? consumedAt
    }

    PasswordResetToken {
        String id PK
        String token UK
        String userId FK, UK
        DateTime expiresAt
        DateTime createdAt
        DateTime? consumedAt
    }

    Discussion {
        String id PK
        String authorId FK
        String title
        String content
        String category
        String? courseCode
        String[] tags
        Boolean isHidden
        Int score
        Int commentCount
        DateTime createdAt
        DateTime updatedAt
    }

    DiscussionComment {
        String id PK
        String discussionId FK
        String authorId FK
        String content
        Boolean isHidden
        DateTime createdAt
        DateTime updatedAt
    }

    DiscussionVote {
        String id PK
        String discussionId FK
        String userId FK
        Int value
        DateTime createdAt
    }

    Resource {
        String id PK
        String uploaderId FK
        String title
        String? description
        String fileUrl
        String fileKey
        String fileName
        String fileType
        Int fileSize
        String checksumSha256
        String? canonicalHash
        String? extractedText
        String? courseCode
        String category
        String[] tags
        DateTime createdAt
        DateTime updatedAt
    }

    ResourceBookmark {
        String id PK
        String resourceId FK
        String userId FK
        DateTime createdAt
    }

    ResourceDownload {
        String id PK
        String userId FK
        String resourceId FK
        Int pointsCharged
        DateTime createdAt
    }

    PointTransaction {
        String id PK
        String userId FK
        PointTransactionType type
        Int amount
        Int balanceAfter
        String? resourceId FK
        String? checksumSha256
        DateTime createdAt
    }

    MentoringProfile {
        String id PK
        String userId FK, UK
        String[] expertise
        String description
        String availability
        MentoringLevel level
        String[] courseCodes
        Int maxMentees
        Boolean isActive
        Float ratingAvg
        Int ratingCount
        Int sessionsHeld
        Int completedMentorships
        Int responseCount
        Float responseHoursTotal
        DateTime createdAt
        DateTime updatedAt
    }

    MentoringSlot {
        String id PK
        String userId FK
        Int weekday
        String startTime
        String endTime
        DateTime createdAt
    }

    MentoringRequest {
        String id PK
        String mentorId FK
        String menteeId FK
        String message
        String? topic
        String? courseCode
        MentoringRequestStatus status
        String? decisionReason
        String? suggestedMentorId
        DateTime? respondedAt
        DateTime expiresAt
        DateTime createdAt
        DateTime updatedAt
    }

    MentoringWorkspace {
        String id PK
        String requestId FK, UK
        String mentorId FK
        String menteeId FK
        MentoringWorkspaceStatus status
        String title
        String? goalSummary
        String? workspaceId UK
        DateTime startedAt
        DateTime? endedAt
        String? endedById
        String? endReason
        DateTime createdAt
        DateTime updatedAt
    }

    MentoringGoal {
        String id PK
        String workspaceId FK
        String title
        String? description
        Int target
        Int progress
        Boolean isAchieved
        DateTime? completedAt
        DateTime createdAt
        DateTime updatedAt
    }

    MentoringSession {
        String id PK
        String workspaceId FK
        String mentorId FK
        String menteeId FK
        String title
        String? topic
        DateTime scheduledAt
        Int durationMinutes
        MentoringSessionMode mode
        String? location
        MentoringSessionStatus status
        String? notes
        DateTime? completedAt
        String? proposedById
        String? declineReason
        DateTime? pendingScheduledAt
        Int? pendingDurationMinutes
        String? pendingProposedById
        String? pendingReason
        DateTime? reminded24At
        DateTime? reminded1hAt
        DateTime createdAt
        DateTime updatedAt
    }

    MentoringSessionEvent {
        String id PK
        String sessionId FK
        String workspaceId
        String? actorId FK
        MentoringSessionEventType type
        DateTime? fromScheduledAt
        DateTime? toScheduledAt
        String? reason
        DateTime createdAt
    }

    MentoringReview {
        String id PK
        String workspaceId FK
        String? sessionId FK
        String authorId FK
        String targetId FK
        MentoringReviewKind kind
        Int rating
        String? comment
        DateTime createdAt
    }

    MentoringBadge {
        String id PK
        String userId FK
        String code
        MentoringBadgeAudience audience
        String label
        String description
        DateTime awardedAt
    }

    MentoringBlock {
        String id PK
        String userId FK
        String blockedUserId FK
        DateTime createdAt
    }

    MentoringResourceLink {
        String id PK
        String workspaceId FK
        String resourceId
        String addedById
        DateTime createdAt
    }

    Workspace {
        String id PK
        String ownerId FK
        String name
        String description
        String? courseCode
        WorkspaceVisibility visibility
        Boolean isLocked
        String[] tags
        DateTime createdAt
        DateTime updatedAt
    }

    WorkspaceMember {
        String id PK
        String workspaceId FK
        String userId FK
        WorkspaceRole role
        DateTime joinedAt
    }

    WorkspaceMessage {
        String id PK
        String workspaceId FK
        String senderId FK
        String content
        DateTime createdAt
        DateTime? updatedAt
    }

    WorkspaceActivity {
        String id PK
        String workspaceId FK
        String? actorId FK
        WorkspaceActivityType type
        Json metadata
        DateTime createdAt
    }

    DirectConversation {
        String id PK
        DateTime createdAt
        DateTime updatedAt
    }

    DirectConversationMember {
        String id PK
        String conversationId FK
        String userId FK
        DateTime joinedAt
    }

    DirectMessage {
        String id PK
        String conversationId FK
        String senderId FK
        String content
        DateTime createdAt
        DateTime? updatedAt
    }

    PlannerTask {
        String id PK
        String userId FK
        String title
        String? description
        DateTime? dueDate
        TaskPriority priority
        TaskStatus status
        DateTime createdAt
        DateTime updatedAt
    }

    Notification {
        String id PK
        String userId FK
        NotificationType type
        String title
        String message
        String? referenceId
        Boolean isRead
        DateTime createdAt
    }
```

## 3. Domain close-ups

Columns are not repeated here: section 2 is the complete attribute list. These diagrams show only
the relationships inside each cluster.

### 3.1 Identity and tokens

```mermaid
erDiagram
    User ||--o| EmailVerificationToken : "1 to 0..1"
    User ||--o| PasswordResetToken : "1 to 0..1"
```

Each token table is unique on `userId`, so issuing a token deletes the previous one and
only one can ever be live. `consumedAt` is the single-use marker; both the HTTP strategy
and the socket auth service reject an unverified user.

### 3.2 Mentoring aggregate

```mermaid
erDiagram
    User ||--o| MentoringProfile : "has"
    User ||--o{ MentoringSlot : "declares"
    MentoringRequest ||--o| MentoringWorkspace : "accepted into"
    MentoringWorkspace ||--o{ MentoringGoal : "has"
    MentoringWorkspace ||--o{ MentoringSession : "has"
    MentoringSession ||--o{ MentoringSessionEvent : "logs"
    MentoringSession |o--o{ MentoringReview : "receives"
    MentoringWorkspace ||--o{ MentoringReview : "receives"
    MentoringWorkspace ||--o{ MentoringResourceLink : "links"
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
    Resource |o--o{ PointTransaction : "referenced by"
    ResourceDownload }o--|| User : "payer"
    ResourceDownload }o--|| Resource : "entitlement"
```

`ResourceDownload` is both an entitlement (`UNIQUE(userId, resourceId)`, so a user pays
once) and a receipt (`pointsCharged`). `PointTransaction` is the append-only ledger;
`User.points` is the denormalized balance kept in step by `PointsService`, which writes the
ledger row and the balance inside the caller's transaction.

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
| `tokenVersion` | Int | default 0 | bumped on password reset, role change and unverified reset; compared on every request |
| `points` | Int | default 3 | balance mirror of the ledger; `register()` writes 0 so the WELCOME row is the only source |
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
| `Discussion` | `authorId`, `title`, `content`, `category`, `courseCode?`, `tags[]`, `isHidden`, `score`, `commentCount` | IX `authorId`, `category`, `courseCode`, `score` |
| `DiscussionComment` | `discussionId`, `authorId`, `content`, `isHidden` | IX both FKs, cascade |
| `DiscussionVote` | `discussionId`, `userId`, `value` (plus or minus one) | UK(`discussionId`,`userId`) |

`score` and `commentCount` are denormalized so the feed sorts and renders badges without
aggregating. Both are recomputed inside a transaction whenever votes or visible comments
change.

### 4.4 Resource cluster

| Table | Key columns | Constraints |
|---|---|---|
| `Resource` | `uploaderId`, `title`, `fileUrl`, `fileKey`, `fileName`, `fileType`, `fileSize`, `checksumSha256`, `canonicalHash?`, `extractedText?`, `courseCode?`, `category`, `tags[]` | IX `uploaderId`, `category`, `courseCode`, `fileType`, `checksumSha256` |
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
| `MentoringProfile` | `userId` UK, `expertise[]`, `description`, `availability`, `level`, `courseCodes[]`, `maxMentees`, `isActive`, `ratingAvg`, `ratingCount`, `sessionsHeld`, `completedMentorships`, `responseCount`, `responseHoursTotal` | IX `level` |
| `MentoringSlot` | `userId`, `weekday`, `startTime`, `endTime` | UK(`userId`,`weekday`,`startTime`), IX `userId` |
| `MentoringRequest` | `mentorId`, `menteeId`, `message`, `topic?`, `courseCode?`, `status`, `decisionReason?`, `suggestedMentorId?`, `respondedAt?`, `expiresAt` | IX (`mentorId`,`status`), (`menteeId`,`status`), (`status`,`expiresAt`) |
| `MentoringWorkspace` | `requestId` UK, `mentorId`, `menteeId`, `status`, `title`, `goalSummary?`, `workspaceId` UK, `startedAt`, `endedAt?`, `endedById?`, `endReason?` | IX (`mentorId`,`status`), (`menteeId`,`status`) |
| `MentoringGoal` | `workspaceId`, `title`, `description?`, `target`, `progress`, `isAchieved`, `completedAt?` | IX `workspaceId` |
| `MentoringSession` | see 4.6 | |
| `MentoringSessionEvent` | see 4.6 | |
| `MentoringReview` | `workspaceId`, `sessionId?`, `authorId`, `targetId`, `kind`, `rating`, `comment?` | UK(`sessionId`,`authorId`), UK(`workspaceId`,`authorId`,`kind`), IX `targetId` |
| `MentoringBadge` | `userId`, `code`, `audience`, `label`, `description`, `awardedAt` | UK(`userId`,`code`), IX `userId` |
| `MentoringBlock` | `userId`, `blockedUserId` | UK(`userId`,`blockedUserId`), IX `blockedUserId` |
| `MentoringResourceLink` | `workspaceId`, `resourceId`, `addedById` | UK(`workspaceId`,`resourceId`), IX `resourceId` |

No index, partial or otherwise, backs the open-pair rule. `MentoringRequestService.create`
checks the pair in application code and translates a `P2002` into a `409`, but nothing in the
migration raises `P2002` for a duplicate open pair, so two concurrent creates can both
succeed. The same non-atomic count-then-insert shape governs the mentor capacity and cooldown
checks (`INT-03` in `code-review.md` covers the sibling race in workspace membership and
mentor capacity).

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
| `Workspace` | `ownerId`, `name`, `description`, `courseCode?`, `visibility`, `isLocked`, `tags[]` | IX `ownerId`, `visibility` |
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

### 4.9 Trust and safety

| Table | Key columns | Constraints |
|---|---|---|
| `Report` | `reporterId`, `targetType`, `targetId`, `targetUserId`, `contextId?`, `reason`, `details`, `status`, `reviewedById?`, `reviewedAt?`, `adminNote?`, `actionTaken?` | IX (`status`,`createdAt`), (`targetType`,`targetId`), `targetUserId`, (`reporterId`,`targetType`,`targetId`); partial UK on pending rows |

One table serves every reportable module. `targetId` has no FK because it points at a
`Discussion`, `Resource`, `MentoringWorkspace` or `Workspace` depending on
`targetType`; `targetUserId` is derived server-side so the admin can suspend the owner
without a join per module. The partial unique index
`Report_reporterId_targetType_targetId_pending_key` allows one open report per reporter and
target while permitting a fresh report after an earlier one was resolved. `MentoringReport`
was folded into this table by migration `20261106201016_reports_harden`; the legacy
`/mentoring/reports` and `/admin/mentoring/reports` routes now read and write `Report`.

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
| `MentoringBadgeAudience` | `MENTOR`, `MENTEE` |
| `WorkspaceVisibility` | `PUBLIC`, `PRIVATE` |
| `WorkspaceRole` | `OWNER`, `ADMIN`, `MEMBER` (ranked OWNER > ADMIN > MEMBER) |
| `WorkspaceActivityType` | `WORKSPACE_CREATED`, `WORKSPACE_UPDATED`, `MEMBER_ADDED`, `MEMBER_JOINED`, `MEMBER_LEFT`, `MEMBER_REMOVED`, `ROLE_CHANGED`, `OWNERSHIP_TRANSFERRED` |
| `TaskStatus` | `TODO`, `IN_PROGRESS`, `COMPLETED` |
| `TaskPriority` | `LOW`, `MEDIUM`, `HIGH` |
| `PointTransactionType` | `WELCOME`, `UPLOAD_REWARD`, `DOWNLOAD`, `ADJUSTMENT` |
| `NotificationType` | `DISCUSSION_COMMENT`, `MENTORING_REQUEST`, `MENTORING_DECISION`, `MENTORING_SESSION`, `MENTORING_CLOSED`, `MENTORING_BADGE`, `MENTORING_SUGGESTION`, `MENTORING_REPORT`, `REPORT`, `WORKSPACE_INVITATION`, `WORKSPACE_ACTIVITY`, `DIRECT_MESSAGE`, `PLANNER_REMINDER`, `SYSTEM` |
| `ReportTargetType` | `DISCUSSION`, `MENTORING`, `RESOURCE`, `WORKSPACE` |
| `ReportStatus` | `PENDING`, `REVIEWED`, `DISMISSED`, `ACTIONED` |
| `ReportReason` | `HARASSMENT`, `NO_SHOW`, `INAPPROPRIATE_CONTENT`, `ABUSE`, `SPAM`, `PLAGIARISM`, `OTHER` |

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

`ACCEPTED` creates the `MentoringWorkspace` (1:1 via `requestId`) and its chat. `COMPLETED`
also closes the workspace inline, so the mentor's capacity is released  -  but it does **not**
increment `completedMentorships`, unlike the program-level `end()` path (`INT-01` in
`code-review.md`).

### 6.2 Mentoring program

```text
ACTIVE --end (either side) or request completed--> COMPLETED
```

`end()` stamps `endedAt`, `endedById`, `endReason`, marks the accepted request `COMPLETED`,
increments `MentoringProfile.completedMentorships` and unlocks `COMPLETION` reviews. The
request-level `COMPLETE` action skips the counter increment and the notification; that
divergence is `INT-01`.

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

One-open-request-per-pair is enforced in the service, not the schema:
`MentoringRequestService.create` checks the pair and translates a `P2002` into a `409`, but no
partial unique index is present in the committed migration (`INT-03`/`TST-02` in
`code-review.md`). Two concurrent creates can therefore both succeed.

## 8. Migration history

`20261029000000_init` is the baseline. The reporting module was added on top of it.

| Migration | Purpose |
|---|---|
| `20261029000000_init` | Full baseline schema: users, auth tokens, discussions, resources and points, mentoring (profile, slot, request, workspace, goal, session, event, review, badge, report, block, resource link), workspaces and chat, direct messaging, planner, notifications. B-tree indexes only; no GIN, no partial index |
| `20261106194530_add_reports_module` | Adds `Report`, `ReportTargetType`/`ReportStatus`/`ReportReason`, `NotificationType.REPORT` and `User.suspendedUntil` |
| `20261106201015_report_reason_no_show` | Adds `ReportReason.NO_SHOW` so mentoring reports keep their original reason |
| `20261106201016_reports_harden` | Adds `Resource.isHidden`; copies every `MentoringReport` row into `Report` and drops the legacy table and enums |
| `20261106201404_report_context_id` | Adds `Report.contextId` for a secondary reference such as a mentoring session |
| `20261106201500_report_pending_unique` | Partial unique index so one reporter can hold only one open report per target |

`schema.prisma` is the source of truth. Any new index or column needs its own migration
directory committed with it.

## 9. Indexing rationale

Only the indexes actually declared in `schema.prisma` / `20261029000000_init` are listed.

| Access pattern | Index used |
|---|---|
| Discussion feed sorted by score or recency | `Discussion.score`, `authorId`, `category`, `courseCode` |
| Resource listing and duplicate scan | `Resource.uploaderId`, `category`, `courseCode`, `fileType`, `checksumSha256` |
| Tag / expertise filter by array containment | **No index.** `tags @> ...` and `expertise @> ...` are sequential scans; `PRF-04` |
| Mentor discovery by level | `MentoringProfile.level` only; `expertise` and `courseCodes` filters are unindexed |
| Pending request queue | `MentoringRequest(status, expiresAt)` |
| Mentor capacity count | `MentoringWorkspace(mentorId, status)` |
| Upcoming sessions for one program | `MentoringSession(workspaceId, scheduledAt)` |
| Conflict check across a mentor calendar | `MentoringSession(mentorId, scheduledAt)` |
| Sweep for reminders and expiring proposals | `MentoringSession(status, scheduledAt)` |
| Session timeline read | `MentoringSessionEvent(sessionId, createdAt)` |
| Chat history pagination | `WorkspaceMessage(workspaceId, createdAt)` |
| Unread notification badge | `Notification(userId, isRead)` |

`contains` search (`ILIKE '%q%'`) on titles, names and emails has no trigram index either
(`PRF-04`), so every search endpoint is a sequential scan.

Personalized `relevance` sorting deliberately does not use an index: it reads a bounded
candidate window (300 rows) and scores in memory, which is why those responses declare
`meta.total` as the window size and set `meta.personalized`.

