# Diagrams - Use Cases and Activity Flows

Companion to `db.md` (data model) and the `.md/` design documents. Every flow here is
derived from the controllers and services in `src/`, not from intent, so a diagram that
disagrees with the code is a documentation bug.

| Symbol | Meaning |
|---|---|
| `([" ... "])` | Actor |
| `(( ... ))` | Use case |
| `[ ... ]` | Action / process step |
| `{ ... }` | Decision |
| `([ ... ])` | Start / end |

Actors: **Guest** (unauthenticated), **Student** (authenticated, `role = STUDENT`),
**Mentor** (a student with an `MentoringProfile`), **Admin** (`role = ADMIN`),
**System** (scheduled sweep, background job).

---

## 1. System use case diagram

```mermaid
flowchart LR
    Guest(["Guest"])
    Student(["Student"])
    Mentor(["Mentor<br/>(Student + profile)"])
    Admin(["Admin"])
    System(["System<br/>(sweep)"])

    subgraph AUTH["Authentication"]
        UC1(("Register account"))
        UC2(("Verify email"))
        UC3(("Log in"))
        UC4(("Reset password"))
        UC5(("View own identity"))
    end

    subgraph USER["User profile"]
        UC6(("View / edit own profile"))
        UC7(("View another student's public profile"))
    end

    subgraph DISC["Discussions"]
        UC8(("Browse and search discussions"))
        UC9(("Create discussion"))
        UC10(("Comment on discussion"))
        UC11(("Upvote / downvote"))
        UC12(("Edit / delete own content"))
    end

    subgraph RES["Resources"]
        UC13(("Browse and filter resources"))
        UC14(("Upload resource"))
        UC15(("Download resource (spends a point)"))
        UC16(("Bookmark resource"))
        UC17(("View similar / duplicate resources"))
    end

    subgraph MENT["Mentoring"]
        UC18(("Discover and filter mentors"))
        UC19(("View mentor profile and availability"))
        UC20(("Publish mentor profile and slots"))
        UC21(("Send mentoring request"))
        UC22(("Accept / decline request"))
        UC23(("Cancel / complete request"))
        UC24(("Propose a session"))
        UC25(("Confirm / decline a session"))
        UC26(("Reschedule a session"))
        UC27(("Cancel or complete a session"))
        UC28(("Manage goals and progress"))
        UC29(("Share a resource into the space"))
        UC30(("Rate a session"))
        UC31(("End the program and review it"))
        UC32(("Earn badges"))
        UC33(("File a misconduct report"))
        UC34(("Block / unblock a user"))
        UC35(("Moderate mentoring reports"))
    end

    subgraph WS["Workspaces and chat"]
        UC36(("Browse / search workspaces"))
        UC37(("Create workspace"))
        UC38(("Join a public workspace"))
        UC39(("Add or remove members"))
        UC40(("Change role / transfer ownership"))
        UC41(("Send and read messages"))
        UC42(("Join workspace realtime room"))
        UC43(("View workspace activity log"))
    end

    subgraph NOTIF["Notifications"]
        UC44(("List notifications"))
        UC45(("Mark read / read all"))
        UC46(("Receive realtime push"))
    end

    subgraph ADM["Administration"]
        UC47(("View system health"))
        UC48(("List and update users"))
        UC49(("Hide discussions and comments"))
        UC50(("Activate / deactivate mentors"))
        UC51(("Lock / unlock workspaces"))
    end

    subgraph FUTURE["Modelled, no endpoint yet"]
        UC52(("Manage personal tasks"))
        UC53(("Direct message a student"))
    end

    %% Guest
    Guest --> UC1
    Guest --> UC3
    Guest --> UC4
    Guest --> UC8
    Guest --> UC13

    %% Student
    Student --> UC2
    Student --> UC5
    Student --> UC6
    Student --> UC7
    Student --> UC9
    Student --> UC10
    Student --> UC11
    Student --> UC12
    Student --> UC14
    Student --> UC15
    Student --> UC16
    Student --> UC17
    Student --> UC18
    Student --> UC19
    Student --> UC21
    Student --> UC23
    Student --> UC24
    Student --> UC25
    Student --> UC26
    Student --> UC27
    Student --> UC28
    Student --> UC29
    Student --> UC30
    Student --> UC31
    Student --> UC33
    Student --> UC34
    Student --> UC36
    Student --> UC37
    Student --> UC38
    Student --> UC41
    Student --> UC42
    Student --> UC43
    Student --> UC44
    Student --> UC45
    Student --> UC46

    %% Mentor
    Mentor --> UC20
    Mentor --> UC22
    Mentor --> UC32
    Mentor --> UC39
    Mentor --> UC40

    %% Admin
    Admin --> UC35
    Admin --> UC47
    Admin --> UC48
    Admin --> UC49
    Admin --> UC50
    Admin --> UC51

    %% System
    System --> UC32
    System --> UC46
```

### 1.1 Use cases by actor (checklist)

| Actor | Use cases |
|---|---|
| Guest | register, log in, reset password, browse discussions, browse resources |
| Student | everything a Guest can do plus: verify email, own profile, create/comment/vote, upload/download/bookmark, discover mentors, request mentoring, all session actions, goals, share resources, rate, end program, report, block, create/join workspace, message, notifications |
| Mentor | publish profile and slots, accept/decline requests, manage members, earn badges |
| Admin | moderate mentoring reports, system health, user management, hide content, activate/deactivate mentors, lock workspaces |
| System | award badges, push notifications, expire requests and proposals, send reminders |

Direct messaging (`DirectConversation`, `DirectMessage`) and the academic planner
(`PlannerTask`) exist in the schema but have no controller or service, so they are drawn
in a separate "modelled, no endpoint yet" group rather than mixed with implemented use
cases. Nothing in that group is reachable over HTTP today.

---

## 2. Activity diagrams

### 2.1 Authentication — registration and verification

```mermaid
flowchart TD
    S([Start]) --> SUBMIT["Guest submits<br/>email, password, fullName<br/>studentId, program, year"]

    SUBMIT --> V{"Payload valid?"}
    V -->|no| E400["400 validation error"] --> S

    V -->|yes| DUP{"Email or studentId<br/>already exists?"}
    DUP -->|yes| E409["409 conflict"] --> S

    DUP -->|no| HASH["Hash password<br/>bcrypt, 12 rounds"]

    HASH --> TX["Transaction:<br/>create User<br/>grant 3 welcome points"]

    TX --> TOK["Issue email verification token<br/>delete previous ones<br/>24h expiry"]

    TOK --> MAIL["Send verification email"]
    MAIL --> R200["201 safe user payload<br/>no points, no hash"]
    R200 --> S

    R200 -.->|later| VER["Guest submits token"]
    VER --> VTOK{"Token exists,<br/>unconsumed, unexpired?"}
    VTOK -->|no| E400B["400 invalid or expired"] --> S
    VTOK -->|yes| VOK["Consume token<br/>set isEmailVerified"]
    VOK --> LOGINOK([Account usable])
```

Notes: registration is transactional *only* for user + welcome points; the email is sent
after commit, so a mail outage cannot roll back an account. The token table is unique per
user, hence "delete previous ones".

### 2.2 Authentication — login and password reset

```mermaid
flowchart TD
    S([Start]) --> L["Student submits email + password"]
    L --> F["Find user by lower-cased email"]

    F --> EX{"User exists<br/>and has a password?"}
    EX -->|no| U401["401 invalid credentials"] --> S

    EX -->|yes| CMP{"bcrypt compare<br/>matches?"}
    CMP -->|no| U401

    CMP -->|yes| VER{"isEmailVerified?"}
    VER -->|no| U401B["401 verify your email first"] --> S

    VER -->|yes| JWT["Sign JWT<br/>sub + role"]
    JWT --> OK["200 token + safe user"] --> S

    %% Reset path
    S -.->|forgot| FP["Student submits email"]
    FP --> FE{"User exists?"}
    FE -->|no| SILENT["200 generic response<br/>account not disclosed"] --> S
    FE -->|yes| RT["Delete old reset tokens<br/>create 15m token<br/>send email"]
    RT --> SILENT

    SILENT -.->|user clicks link| RP["Submit token + new password"]
    RP --> RV{"Token valid,<br/>unconsumed, unexpired?"}
    RV -->|no| R400["400 invalid or expired"] --> S
    RV -->|yes| RH["Consume token<br/>hash new password"]
    RH --> RDONE([Password changed])
```

`forgotPassword` deliberately returns the same response whether or not the account
exists, so the endpoint cannot be used to enumerate registered emails.

### 2.3 User profile

```mermaid
flowchart TD
    S([Start]) --> P["Student opens their profile"]
    P --> ME["GET /users/me"]
    ME --> PM["Return private profile:<br/>public fields + email,<br/>role, points, verified"]

    PM --> EDIT{"Edit?"}
    EDIT -->|no| S
    EDIT -->|yes| SUB["PATCH /users/me<br/>fullName, year, bio,<br/>avatarUrl, interest"]
    SUB --> VAL{"Valid?"}
    VAL -->|no| E400["400"] --> S
    VAL -->|yes| UPD["Update row"]
    UPD --> NF{"Row still exists?"}
    NF -->|no| E404["404 not found"] --> S
    NF -->|yes| OUT["Return updated private profile"] --> S

    PM -.->|viewing someone else| PUB["GET /users/:id"]
    PUB --> PUBC["Public projection only:<br/>no email, no points,<br/>no role"] --> S
```

The public projection is a separate `select`, not a filter on the private one, so a new
private column cannot leak by default.

### 2.4 Discussions

```mermaid
flowchart TD
    S([Start]) --> LIST["Guest or student opens the feed"]
    LIST --> AUTHQ{"Authenticated<br/>and sort = relevance?"}

    AUTHQ -->|no| SQL["SQL order:<br/>recent | top by score |<br/>discussed by commentCount"]
    AUTHQ -->|yes| AFF["Build affinity map<br/>interests + own posts +<br/>votes + comments"]

    AFF --> HAS{"Affinity empty?<br/>(cold start)"}
    HAS -->|yes| SQLM["Same SQL order,<br/>meta.personalized = false"]
    HAS -->|no| WIN["Fetch bounded window<br/>300 newest rows"]
    WIN --> SCORE["Score in memory<br/>tags + recency + engagement"]
    SCORE --> PAGE["Sort, page, project cards"]

    SQL --> RESP["Paginated cards<br/>excerpt only"]
    SQLM --> RESP
    PAGE --> RESP
    RESP --> S

    %% Create
    S -.-> C["Student creates discussion<br/>title, content, category,<br/>courseCode, tags"]
    C --> CV{"Valid?"}
    CV -->|no| E400["400"] --> S
    CV -->|yes| CR["Insert Discussion<br/>isHidden = false, score = 0"]
    CR --> CRESP["201 card with viewerVote = 0"] --> S

    %% Comment
    S -.-> CO["Student comments"]
    CO --> COV{"Discussion visible?"}
    COV -->|no| E404["404"] --> S
    COV -->|yes| COTX["Transaction:<br/>insert comment<br/>increment commentCount"]
    COTX --> NOTIFY{"Author is<br/>someone else?"}
    NOTIFY -->|yes| N["Notify DISCUSSION_COMMENT<br/>push over socket"]
    NOTIFY -->|no| COOUT["201 comment"]
    N --> COOUT --> S

    %% Vote
    S -.-> VO["Student votes +1 / -1"]
    VO --> VEX{"Existing vote<br/>same value?"}
    VEX -->|yes| DEL["Delete vote (toggle off)"]
    VEX -->|no| UPS["Upsert vote"]
    DEL --> RECOMP["Recompute score<br/>write back to Discussion"]
    UPS --> RECOMP
    RECOMP --> VOUT["200 score + viewerVote"] --> S
```

### 2.5 Resources — upload with duplicate detection

```mermaid
flowchart TD
    S([Start]) --> UP["Student uploads file<br/>+ title, category,<br/>courseCode, tags"]

    UP --> FV{"File present,<br/>at most 20MB, extension allowed?"}
    FV -->|no| E400["400 bad request"] --> S

    FV -->|yes| H1["SHA-256 of raw bytes"]
    H1 --> L1{"Exact checksum<br/>already in Resource?"}
    L1 -->|yes| DUP1["409 with duplicates list"] --> S

    L1 -->|no| EXT["Extract text<br/>pdf / docx / pptx / txt"]
    EXT --> H2["Canonical text hash"]
    H2 --> TEXT{"Text extractable?"}

    TEXT -->|no| STORE
    TEXT -->|yes| L2{"Same canonical hash?"}
    L2 -->|yes| DUP2["409 near-duplicate (level 2)"] --> S

    L2 -->|no| L3["TF-IDF cosine over<br/>stored corpus"]
    L3 --> SIM{"Any hit at least 0.8 similarity?"}
    SIM -->|yes| DUP3["409 similar resource (level 3)"] --> S
    SIM -->|no| STORE

    STORE["Store file via storage driver<br/>local disk or R2"] --> KEY["Build key<br/>resources/YYYY/uuid.ext"]

    KEY --> TX["Transaction:<br/>insert Resource<br/>with hashes + extracted text"]
    TX --> ROLE{"Uploader is STUDENT?"}
    ROLE -->|yes| REW["Credit +2 points<br/>ON CONFLICT userId+checksum<br/>DO NOTHING"]
    ROLE -->|no| OUT
    REW --> OUT["201 resource<br/>downloadCost = 1<br/>viewerHasAccess = true"]
    OUT --> S
```

The three duplicate levels short-circuit: once level 1 matches, levels 2 and 3 are
skipped, so a re-upload costs one query rather than a full corpus scan.

### 2.6 Resources — download and point charge

```mermaid
flowchart TD
    S([Start]) --> DL["Student requests download"]
    DL --> FIND{"Resource exists?"}
    FIND -->|no| E404["404"] --> S

    FIND -->|yes| FILE{"File present<br/>in storage?"}
    FILE -->|no| E404B["404 file missing"] --> S

    FILE -->|yes| EX{"Viewer is ADMIN<br/>or the uploader?"}
    EX -->|yes| SEND

    EX -->|no| ENT["Try to insert entitlement<br/>ResourceDownload<br/>ON CONFLICT DO NOTHING"]

    ENT --> NEW{"Inserted?"}
    NEW -->|no| SEND

    NEW -->|yes| DEB["UPDATE User<br/>points = points - 1<br/>WHERE points >= 1"]

    DEB --> BAL{"Rows affected?"}
    BAL -->|no| E402["402 insufficient points<br/>required + balance"] --> S

    BAL -->|yes| LEDGER["Set pointsCharged = 1<br/>insert DOWNLOAD ledger row<br/>balanceAfter"]
    LEDGER --> SEND["Stream file<br/>attachment headers"]
    SFIN --> S
```

Only the *first* download is charged; the entitlement insert is the idempotency guard, so
a double click cannot debit twice.

### 2.7 Workspaces — create, join, manage

```mermaid
flowchart TD
    S([Start]) --> C["Student creates workspace<br/>name, description,<br/>visibility, tags"]

    C --> CV{"Valid?"}
    CV -->|no| E400["400"] --> S
    CV -->|yes| TX["Transaction:<br/>insert Workspace<br/>insert WorkspaceMember role OWNER<br/>log WORKSPACE_CREATED"]
    TX --> CD["201 detail, viewerRole = OWNER"] --> S

    %% Join
    S -.-> J["Student opens a workspace"]
    J --> JV{"Exists and<br/>visibility = PUBLIC?"}
    JV -->|no| E404["404 not found"] --> S

    JV -->|yes| LOCK{"isLocked?"}
    LOCK -->|yes| E403["403 workspace locked"] --> S

    LOCK -->|no| CAP{"member count below 200?"}
    CAP -->|no| E400B["400 member limit"] --> S
    CAP -->|yes| MEM{"Already a member?"}
    MEM -->|yes| JD["Return detail (idempotent)"] --> S
    MEM -->|no| JTX["Transaction:<br/>insert MEMBER<br/>log MEMBER_JOINED"]
    JTX --> JD

    %% Role changes
    S -.-> RC["Owner changes a member's role"]
    RC --> ROC{"Actor is OWNER?"}
    ROC -->|no| E403B["403"] --> S
    ROC -->|yes| TRG{"Target is OWNER?"}
    TRG -->|yes| E403C["403 cannot change owner"] --> S
    TRG -->|no| ADM{"Promoting to ADMIN<br/>and fewer than 10 admins?"}
    ADM -->|no| E400C["400 admin limit"] --> S
    ADM -->|yes| RUTX["Update role<br/>log ROLE_CHANGED"]
    RUTX --> EVICT["Evict user from socket room<br/>broadcast role-changed"] --> S

    %% Ownership transfer
    S -.-> TO["Owner transfers ownership"]
    TO --> TOV{"Target is a member?"}
    TOV -->|no| E404B["404 member not found"] --> S
    TOV -->|yes| TOTX["Transaction:<br/>Workspace.ownerId = target<br/>target role OWNER<br/>actor role ADMIN<br/>log OWNERSHIP_TRANSFERRED"]
    TOTX --> TON["Notify target<br/>broadcast"] --> S
```

### 2.8 Workspace messaging (REST and socket share one path)

```mermaid
flowchart TD
    S([Start]) --> TR{"Transport?"}

    TR -->|REST| R["POST /workspaces/:id/messages"]
    TR -->|Socket| WS["workspace:message event"]

    WS --> SA{"Socket authenticated?"}
    SA -->|no| SERR["ack error: not authenticated"] --> S
    SA -->|yes| BUD{"Within 30 msgs / minute?"}
    BUD -->|no| BERR["ack error: slow down"] --> S
    BUD -->|yes| PATH

    R --> PATH["createMessage<br/>(shared by both transports)"]

    PATH --> TRIM["Trim content"]
    TRIM --> CV{"1..4000 chars?"}
    CV -->|no| E400["400 invalid content"] --> S

    CV -->|yes| LOAD["Load workspace<br/>+ caller's membership"]
    LOAD --> MEM{"Member?"}
    MEM -->|no| E404["404 workspace not found<br/>(hides private ids)"] --> S

    MEM -->|yes| LOCK{"isLocked?"}
    LOCK -->|yes| E403["403 locked"] --> S

    LOCK -->|no| INS["Insert WorkspaceMessage"]
    INS --> BCAST["Broadcast to room<br/>workspace:{id}"]
    BCAST --> OK["Ack / 201 message"] --> S
```

Outsiders get `404`, not `403`, so a private workspace id cannot be probed.

### 2.9 Mentoring — become a mentor and publish availability

```mermaid
flowchart TD
    S([Start]) --> C["Student creates mentor profile<br/>expertise, description,<br/>availability text, level,<br/>courseCodes, maxMentees,<br/>slots array"]

    C --> VAL{"Valid?<br/>1-5 tagged expertise,<br/>10-1000 char description,<br/>maxMentees 1-3,<br/>slots at most 30"}
    VAL -->|no| E400["400"] --> S

    VAL -->|yes| DUP{"Profile already exists?"}
    DUP -->|yes| E409["409"] --> S

    DUP -->|no| TX["Transaction:<br/>insert MentoringProfile<br/>replace MentoringSlot rows"]
    TX --> OUT["201 profile + slots"] --> S

    %% Update
    S -.-> U["Mentor updates profile"]
    U --> UV{"Valid?"}
    UV -->|no| E400B["400"] --> S
    UV -->|yes| CAP{"Lowering maxMentees<br/>below active mentees?"}
    CAP -->|yes| E409B["409 capacity conflict"] --> S
    CAP -->|no| UTX["Update profile row<br/>replace slots if provided"] --> S

    %% Deactivate
    S -.-> D["Mentor stops mentoring"]
    D --> SOFT["isActive = false<br/>history preserved"]
    SOFT --> DDOUT["Removed from discovery<br/>no new requests accepted"] --> S
```

### 2.10 Mentoring — request lifecycle

```mermaid
flowchart TD
    S([Start]) --> R["Mentee sends a request<br/>mentorId, message,<br/>topic, courseCode"]

    R --> SELF{"Mentor is self?"}
    SELF -->|yes| E400["400 cannot request yourself"] --> S

    SELF -->|no| BLK{"Either side blocked<br/>the other?"}
    BLK -->|yes| E404["404 mentor unavailable"] --> S

    BLK -->|no| MP{"Mentor profile<br/>exists and active?"}
    MP -->|no| E404B["404 not found or inactive"] --> S

    MP -->|yes| CHECKS["Parallel checks:<br/>active mentees vs capacity,<br/>mentee's active mentors,<br/>pending count, recent decline"]

    CHECKS --> CAP{"Capacity free?"}
    CAP -->|no| E409A["409 at capacity"] --> S

    CAP -->|yes| CD{"Declined within<br/>7 days?"}
    CD -->|yes| E409B["409 cooldown"] --> S

    CD -->|no| PEND{"Pending requests<br/>fewer than 5?"}
    PEND -->|no| E409C["409 too many pending"] --> S

    PEND -->|yes| ACT{"Mentee already<br/>has an active mentor?"}
    ACT -->|yes| E409D["409 end current program first"] --> S

    ACT -->|no| INS["Insert PENDING request<br/>expiresAt = now + 7d"]
    INS --> UNIQ{"Unique open-pair<br/>index violated?"}
    UNIQ -->|yes| E409E["409 already open"] --> S
    UNIQ -->|no| NOTIF["Notify mentor"] --> OUT["201 request"] --> S

    %% Decision
    OUT -.-> D["Mentor opens request"]
    D --> EXP{"expiresAt passed?"}
    EXP -->|yes| MARK["Mark EXPIRED"] --> E409F["409 expired"] --> S

    EXP -->|no| DEC{"Decision?"}

    DEC -->|decline| REAS{"Reason provided?"}
    REAS -->|no| E400B["400 reason required"] --> S
    REAS -->|yes| SUG["Validate suggested mentor"] --> REJ["Conditional update<br/>PENDING -> REJECTED<br/>record response time<br/>notify mentee"] --> S

    DEC -->|cancel| CAN["Conditional update<br/>PENDING -> CANCELLED"] --> S

    DEC -->|accept| LOCK["Transaction:<br/>SELECT profile FOR UPDATE<br/>recount active mentees"]
    LOCK --> LOK{"Still active<br/>and free?"}
    LOK -->|no| E409G["409 no longer accepting"] --> S
    LOK -->|yes| ACC["Update PENDING -> ACCEPTED<br/>increment response stats"]
    ACC --> SPACE["Create MentoringWorkspace<br/>+ private chat workspace<br/>+ evaluate badges"]
    SPACE --> AN["Notify mentee"] --> S

    DEC -->|complete| COMP["Conditional update -> COMPLETED<br/>close the mentoring space<br/>release mentor capacity"] --> S
```

The acceptance path takes a row lock (`SELECT ... FOR UPDATE`) on the mentor's profile
before recounting, so two concurrent accepts cannot both see a free slot.

### 2.11 Mentoring — session booking lifecycle

```mermaid
flowchart TD
    S([Start]) --> P["Participant proposes session<br/>title, scheduledAt,<br/>duration, mode, location"]

    P --> ACT{"Program ACTIVE?"}
    ACT -->|no| E409["409 not active"] --> S

    ACT -->|yes| LEAD{"At least 30 min<br/>in the future?"}
    LEAD -->|no| E400["400 lead time"] --> S

    LEAD -->|yes| ROLE{"Proposer is the mentee?"}

    ROLE -->|yes| SLOTS{"Mentor has declared slots?"}
    SLOTS -->|no| E409B["409 mentor has no availability"] --> S
    SLOTS -->|yes| INSLOT{"Window fully inside<br/>one slot occurrence?"}
    INSLOT -->|no| E400B["400 outside availability"] --> S
    INSLOT -->|yes| CONF

    ROLE -->|no| OUTSIDE["Flag outsideAvailability<br/>(mentor override)"]
    OUTSIDE --> CONF

    CONF["Conflict check across all spaces<br/>for both parties"] --> CLASH{"Overlaps a SCHEDULED<br/>or PROPOSED session?"}
    CLASH -->|yes| E409C["409 conflict"] --> S

    CLASH -->|no| INS["Transaction:<br/>insert PROPOSED session<br/>with proposedById<br/>append PROPOSED event"]
    INS --> N1["Notify the other side"] --> POUT["201 session"] --> S

    %% Decision
    POUT -.-> D["Other participant responds"]
    D --> WHO{"Caller is the proposer?"}
    WHO -->|yes| E403["403 cannot self-confirm"] --> S

    WHO -->|no| DEC{"Decision?"}

    DEC -->|decline| DR{"Reason given?"}
    DR -->|no| E400C["400 reason required"] --> S
    DR -->|yes| DD["Conditional update<br/>PROPOSED -> DECLINED<br/>store declineReason<br/>append DECLINED event"] --> N2["Notify proposer"] --> S

    DEC -->|confirm| DF["Conditional update<br/>PROPOSED -> SCHEDULED<br/>append CONFIRMED event"] --> N3["Notify proposer"] --> S

    %% Reschedule
    S -.-> RS["Participant proposes new time"]
    RS --> ST{"Status = SCHEDULED?"}
    ST -->|no| E409D["409 only scheduled"] --> S
    ST -->|yes| PEND{"A reschedule<br/>already pending?"}
    PEND -->|yes| E409E["409 already pending"] --> S
    PEND -->|no| RV["Re-run lead time, slot and<br/>conflict checks"]
    RV --> SNAP["Conditional write:<br/>pending* snapshot only<br/>live time untouched<br/>append RESCHEDULE_PROPOSED"]
    SNAP --> RN["Notify other side"] --> S

    SNAP -.-> RD["Other side responds to reschedule"]
    RD --> RDEC{"Decision?"}
    RDEC -->|decline| RC["Clear snapshot<br/>keep old time<br/>append RESCHEDULE_DECLINED"] --> S
    RDEC -->|confirm| RECHK["Re-check calendar now"]
    RECHK --> RAPPLY["Copy snapshot into scheduledAt<br/>clear snapshot<br/>append RESCHEDULE_CONFIRMED"] --> S

    %% Cancel / complete
    S -.-> CX["Participant cancels"]
    CX --> CXS{"Status PROPOSED<br/>or SCHEDULED?"}
    CXS -->|no| E409F["409 cannot cancel"] --> S
    CXS -->|yes| CAPP["Conditional update -> CANCELLED<br/>clear pending snapshot<br/>append CANCELLED event"] --> CN["Notify other side"] --> S

    S -.-> CP["Participant marks session held"]
    CP --> CPS{"Status = SCHEDULED?"}
    CPS -->|no| E409G["409"] --> S
    CPS -->|yes| CAPP2["Conditional update -> COMPLETED<br/>completedAt = now<br/>append COMPLETED event"]
    CAPP2 --> CNT["Increment mentor sessionsHeld<br/>re-evaluate badges"] --> S
```

### 2.12 Mentoring — goals, reviews, closing

```mermaid
flowchart TD
    S([Start]) --> G["Participant adds a goal<br/>title, description, target"]

    G --> GA{"Program ACTIVE?"}
    GA -->|no| E409["409 not active"] --> S
    GA -->|yes| GI["Insert goal<br/>progress = 0"]
    GI --> GN["Notify the other side"] --> S

    S -.-> GU["Participant updates progress"]
    GU --> GUA{"Program ACTIVE?"}
    GUA -->|no| E409B["409 not active"] --> S
    GUA -->|yes| CLAMP["progress = min(input, target)"]
    CLAMP --> ACH{"Reached target?"}
    ACH -->|yes, first time| STAMP["isAchieved = true<br/>completedAt = now<br/>re-evaluate mentee badges"]
    ACH -->|no| SAVE["Persist progress"]
    STAMP --> SAVE --> S

    %% Session review
    S -.-> SR["Participant rates a session"]
    SR --> SRC{"Session COMPLETED?"}
    SRC -->|no| E409C["409 rate after completion"] --> S
    SRC -->|yes| SRI["Insert SESSION review<br/>author + target = other side"]
    SRI --> SRU{"Unique violated?"}
    SRU -->|yes| E409D["409 already rated"] --> S
    SRU -->|no| RATING["Recompute target ratingAvg<br/>and ratingCount"] --> S

    %% End program
    S -.-> FIN["Either side ends the program"]
    FIN --> ENDA{"Program ACTIVE?"}
    ENDA -->|no| E409E["409 already closed"] --> S
    ENDA -->|yes| ETX["Transaction:<br/>conditional ACTIVE -> COMPLETED<br/>stamp endedAt/By/Reason<br/>request ACCEPTED -> COMPLETED<br/>increment completedMentorships"]
    ETX --> EOUT["Notify other side<br/>re-evaluate both sides' badges"]
    EOUT --> SUMMARY["Return completion summary"] --> S

    %% Completion review
    S -.-> CR["Participant writes a final review"]
    CR --> CRA{"Program ended?"}
    CRA -->|no| E409F["409 end the program first"] --> S
    CRA -->|yes| CRI["Insert COMPLETION review"]
    CRI --> CRU{"Unique per author + kind?"}
    CRU -->|yes| E409G["409 already reviewed"] --> S
    CRU -->|no| CRR["Recompute rating<br/>evaluate mentor badges"] --> S
```

### 2.13 Mentoring — safety: report and block

```mermaid
flowchart TD
    S([Start]) --> B["Student blocks another user"]
    B --> BSELF{"Blocking self?"}
    BSELF -->|yes| E400["400"] --> S
    BSELF -->|no| BTGT{"Target exists?"}
    BTGT -->|no| E404["404"] --> S
    BTGT -->|yes| BINS["Insert block<br/>skip duplicates (idempotent)"]
    BINS --> BCAN["Cancel PENDING requests<br/>between the pair, both directions"]
    BCAN --> BOUT["Hidden from discovery<br/>and from request creation"] --> S

    S -.-> UB["Student unblocks"]
    UB --> UBD{"Block row exists?"}
    UBD -->|no| E404B["404"] --> S
    UBD -->|yes| UBDEL["Delete block row"] --> S

    %% Report
    S -.-> RP["Participant files a report<br/>reason, details,<br/>workspaceId, sessionId?"]
    RP --> RPV{"Valid?"}
    RPV -->|no| E400B["400"] --> S
    RPV -->|yes| RPW{"Reporter is a participant<br/>of that workspace?"}
    RPW -->|no| E404C["404 space not found"] --> S
    RPW -->|yes| RPS{"Session belongs<br/>to that space?"}
    RPS -->|no| E400C["400 session mismatch"] --> S
    RPS -->|yes| RPINS["Insert PENDING report<br/>target derived from the pair"]
    RPINS --> RPADM["Notify every ADMIN"] --> S

    %% Admin resolution
    RPINS -.-> AR["Admin reviews the queue"]
    AR --> ARA{"Report still open?"}
    ARA -->|no| E409["409 already closed"] --> S
    ARA -->|yes| APICK{"Decision?"}
    APICK -->|dismiss| AD["status = DISMISSED<br/>store admin note"]
    APICK -->|review| ARV["status = REVIEWED<br/>store admin note"]
    APICK -->|action| AA["Transaction:<br/>deactivate target's mentor profile<br/>status = ACTIONED"]
    AD --> AN["Notify target"]
    ARV --> AN
    AA --> AN
    AN --> S
```

`ACTIONED` is the only moderation lever in this module: it deactivates the mentor profile,
which removes them from discovery and blocks new requests without deleting history.

### 2.14 Notifications

```mermaid
flowchart TD
    S([Start]) --> E["A module performs an action<br/>that needs to notify someone"]

    E --> CALL["Call NotificationsService.create<br/>userId, type, title,<br/>message, referenceId"]

    CALL --> INS["Insert Notification row<br/>isRead = false"]
    INS --> EMIT["Gateway emits<br/>notification:new to user:{id}"]
    EMIT --> FAIL{"Delivery failed?"}
    FAIL -->|yes| LOG["Log warning, swallow<br/>row stays persisted"] --> DONE([Caller unaffected])
    FAIL -->|no| DONE

    %% Client side
    S -.-> CONN["Client connects to<br/>/notifications namespace"]
    CONN --> AUTH{"JWT valid and<br/>account verified?"}
    AUTH -->|no| DC["Disconnect"] --> S
    AUTH -->|yes| JOIN["Join room user:{id}"]
    JOIN --> EXP["Schedule disconnect<br/>at token expiry"]
    EXP --> REVAL["Re-validate account<br/>every 5 minutes"]
    REVAL --> REV{"Still valid?"}
    REV -->|no| DC
    REV -->|yes| REVAL

    JOIN -.-> READ["Client lists notifications<br/>page, limit, unreadOnly"]
    READ --> MARK{"Mark as read?"}
    MARK -->|single| M1["PATCH /notifications/:id/read<br/>scoped to owner"]
    MARK -->|all| M2["PATCH /notifications/read-all"]
    M1 --> UNREAD["Return unreadCount"]
    M2 --> UNREAD
```

Notification fan-out is intentionally fire-and-forget: `create` never throws, so a push
failure cannot undo a mentoring acceptance or a comment.

### 2.15 Admin — moderation and health

```mermaid
flowchart TD
    S([Start]) --> AC["Admin calls /admin/*"]
    AC --> RG{"RolesGuard:<br/>role = ADMIN?"}
    RG -->|no| F403["403 forbidden"] --> S
    RG -->|yes| PICK{"Action"}

    PICK -->|health| H["Count users, discussions,<br/>comments, resources,<br/>profiles, requests, workspaces,<br/>tasks, notifications"]
    H --> HOUT["status, uptime, timestamp,<br/>metadata counts"] --> S

    PICK -->|list users| LU["Filter by search + role<br/>paginated safe projection"]
    LU --> S

    PICK -->|update user| UU["Update role and/or<br/>isEmailVerified"]
    UU --> UUNF{"Row exists?"}
    UUNF -->|no| E404["404"] --> S
    UUNF -->|yes| S

    PICK -->|hide discussion| HD["Set isHidden"]
    HD --> HDN{"Row exists?"}
    HDN -->|no| E404B["404"] --> S
    HDN -->|yes| S
    NOTE1["Hidden content disappears<br/>from public feeds"] --- HD

    PICK -->|hide comment| HC["Transaction:<br/>set isHidden<br/>recompute visible commentCount"]
    HC --> S

    PICK -->|mentors| LM["List mentor profiles<br/>paginated"]
    PICK -->|activate mentor| AM["Set isActive"]
    AM --> S

    PICK -->|workspaces| LW["List workspaces<br/>with owner and counts"]
    PICK -->|lock workspace| LK["Set isLocked"]
    LK --> LKN["Messaging and joins blocked<br/>reads still allowed"] --> S
```

### 2.16 Personalization — affinity and ranking

```mermaid
flowchart TD
    S([Start]) --> REQ["List request with sort = relevance<br/>and an authenticated viewer"]

    REQ --> BUILD["Build affinity in one transaction<br/>bounded reads, newest first"]

    BUILD --> SIG["Signals:<br/>explicit interests,<br/>own discussions, own uploads,<br/>upvotes, downvotes,<br/>bookmarks, downloads,<br/>workspace memberships,<br/>mentor expertise"]

    SIG --> MAP{"Positive weight left?"}
    MAP -->|error| EMPTY["Log, return empty map<br/>feed degrades gracefully"] --> FALLBACK
    MAP -->|no| FALLBACK["Fall back to default SQL order<br/>meta.personalized = false"]

    MAP -->|yes| WINDOW["Fetch bounded window<br/>of candidate rows"]
    WINDOW --> SCORE["score = tag affinity<br/>+ recency decay<br/>+ engagement"]
    SCORE --> SORT["Deterministic sort<br/>score, then createdAt, then id"]
    SORT --> PAGE["Page and project cards<br/>add matchScore"]
    PAGE --> OUT["meta.personalized = true<br/>meta.total = window size"] --> S

    FALLBACK --> OUT2["Exact SQL order<br/>exact total"] --> S
```

Ranking is deliberately bounded to a 300-row window rather than scoring the whole table;
that is why `meta.total` changes meaning on this sort and the response says so.

### 2.17 Mentoring — hourly maintenance sweep

```mermaid
flowchart TD
    S([Start]) --> T["Timer fires every hour"]
    T --> RUN{"Sweep already<br/>running?"}
    RUN -->|yes| SKIP([Skip this tick])
    RUN -->|no| SET["Set running = true"]

    SET --> J1["Job 1: expire stale requests"]
    J1 --> J1Q["Update PENDING where<br/>expiresAt <= now, batch 100"]
    J1Q --> J1R["Count expired"]

    J1R --> J2["Job 2: expire stale proposals"]
    J2 --> J2F["Find PROPOSED where<br/>scheduledAt <= now"]
    J2F --> J2L{"Any?"}
    J2L -->|no| J3
    J2L -->|yes| J2U["Per row: conditional update<br/>PROPOSED -> EXPIRED"]
    J2U --> J2C{"Won the race?"}
    J2C -->|no| J2L
    J2C -->|yes| J2E["Append EXPIRED event<br/>notify both participants"] --> J3

    J3["Job 3: send reminders"] --> J3A["Claim reminded24At where<br/>scheduledAt in next 24h"]
    J3A --> J3B["Conditional update on marker<br/>before notifying"]
    J3B --> J3C["Append REMINDER_SENT event<br/>notify both participants"]

    J3C --> J3D["Claim reminded1hAt where<br/>scheduledAt in next 1h"]
    J3D --> J3E["Same claim-then-notify path"]

    J3E --> FIN["running = false"]
    FIN --> S

    SET -.->|error anywhere| LOG["Log warning, keep the timer alive"]
    LOG --> FIN
```

Reminders use the marker columns as a **claim**, so two overlapping sweeps (or two app
instances) cannot double-send. Because the sweep is hourly, the one-hour reminder may
arrive between 60 and 0 minutes before a session — that trade-off is documented in
`09-mentoring-module.md`.

---

## 3. Cross-module event map

```mermaid
flowchart LR
    subgraph Triggers
        ACC["Request accepted"]
        SES["Session completed"]
        GOAL["Goal achieved"]
        CLOSE["Program closed"]
        CMT["Comment created"]
        MEM["Member added / removed"]
        RPT["Report filed / resolved"]
    end

    subgraph Effects
        N["Notification row<br/>+ socket push"]
        CHAT["Private chat workspace<br/>provisioned"]
        BADGE["Badge evaluation"]
        CNT["Denormalized counters<br/>sessionsHeld, ratingAvg,<br/>completedMentorships,<br/>commentCount, score"]
        AUDIT["WorkspaceActivity /<br/>MentoringSessionEvent"]
    end

    ACC --> CHAT
    ACC --> BADGE
    ACC --> N
    SES --> CNT
    SES --> BADGE
    SES --> AUDIT
    GOAL --> BADGE
    CLOSE --> CNT
    CLOSE --> BADGE
    CLOSE --> N
    CMT --> CNT
    CMT --> N
    MEM --> AUDIT
    MEM --> N
    RPT --> N
```

Every arrow is a real call site: `MentoringRequestsService.onAccepted`,
`MentoringSessionsService.complete`, `MentoringWorkspacesService.close`,
`DiscussionsService.createComment`, `WorkspacesService.addMember` / `removeMember`,
`MentoringSafetyService.report` / `resolveReport`.
