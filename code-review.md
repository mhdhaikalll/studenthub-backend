# Code Review — `backend-v2` (StudentHub NestJS API)

**Scope:** full source audit of `src/`, `prisma/schema.prisma`, `package.json`, config, and all 17 spec files.
**Working tree at review time:** dirty (13 modified files, untracked `src/common/swagger/`, `src/**/dto/*-response.dto.ts`, `.agents/`, `skills-lock.json`).
**No code was changed by the reviewer.** `npm test`, `npm run build`, and `npm run lint` were **not** executed (shell denied in review mode), so every finding below is derived from reading source, not from a failing run. The implementing agent must re-verify each acceptance test after fixing.

---

## How to use this document

This file is the hand-off spec for a security-hardening pass. It is written to be executed top-to-bottom.

- Every finding has an **ID**, a **severity**, a **category**, exact **`file:line`** anchors, the **impact**, the **required change**, and an **acceptance test**.
- Items are grouped by *what is actually concerning* (the concern area), not by file. A security pass should follow the **Implementation order** at the end, which sequences by exploitability × blast radius.
- Do not fix an `S3` by refactoring an `S1`. If a fix would grow a file that is already flagged in `ARC`, extract first (see `ARC-05`).
- Tick the checkbox when the acceptance test passes, not when the code compiles.

### Severity definitions

| Label | Meaning | Release gate |
|---|---|---|
| **S1 — Critical** | Security hole, data loss/corruption, or a shipped feature that provably cannot work. | Blocks release. |
| **S2 — High** | Real defect or security weakness with a plausible exploit/damage path. | Must fix before production. |
| **S3 — Medium** | Degrades correctness, performance, or maintainability. No immediate exploit. | Fix in the same cycle if cheap. |

### Summary

| ID | Severity | Category | One-line |
|---|---|---|---|
| SEC-01 | S1 | Security / Auth | Verification token is never delivered; registration is a dead end |
| SEC-02 | S1 | Security / Auth | JWT claims never re-validated; no revocation path |
| SEC-03 | S1 | Security / Input | Unbounded multipart upload buffered in RAM |
| SEC-04 | S1 | Security / Input | Zip decompression bomb in DOCX/PPTX extraction |
| SEC-05 | S2 | Security / Input | `?flag=false` coerced to `true`; admin filters inverted |
| SEC-06 | S2 | Security / Transport | No `helmet` / `nosniff` on responses |
| SEC-07 | S2 | Security / DoS | Per-IP throttle without `trust proxy`; expensive routes share one budget |
| SEC-08 | S2 | Security / Auth | Email/student-ID enumeration on register |
| SEC-09 | S3 | Security / Config | `CORS_ORIGIN` unset fails closed but silently |
| SEC-10 | S3 | Security / Input | File type checked by extension+MIME only, never magic bytes |
| SEC-11 | S3 | Security / Info | `/admin/system-health` discloses node version, timezone, memory |
| INT-01 | S1 | Integrity | Two divergent "end program" implementations |
| INT-02 | S1 | Integrity | `MentoringExpiryService.sweep()` is never invoked |
| INT-03 | S2 | Integrity | Member-capacity checks are not atomic |
| INT-04 | S2 | Integrity | `ensureChat` races into orphaned workspaces |
| INT-05 | S2 | Integrity | `outsideAvailability` hardcoded `false` after create |
| INT-06 | S2 | Integrity | Admin demotion race can leave zero admins |
| INT-07 | S3 | Integrity | `User.points` has two sources of truth (schema default vs ledger) |
| INT-08 | S3 | Integrity | Author can edit a moderator-hidden discussion |
| PRF-01 | S2 | Performance | Upload duplicate check is O(500) with double tokenization |
| PRF-02 | S2 | Performance | Writes on read paths (`GET` mutates) |
| PRF-03 | S3 | Performance | Serial notification fan-out |
| PRF-04 | S3 | Performance | `contains` search has no supporting index |
| PRF-05 | S3 | Performance | SHA-256 computed twice per upload |
| ARC-01 | S2 | Architecture | Six copies of pagination |
| ARC-02 | S3 | Architecture | Declared constants unused; literals duplicated |
| ARC-03 | S3 | Architecture | Prisma queries inside a controller |
| ARC-04 | S3 | Architecture | `SocketAuthService` instantiated per module |
| ARC-05 | S3 | Architecture | Five services at 500–736 lines, multi-responsibility |
| ARC-06 | S3 | Architecture | Dead exports / unused loggers / duplicate `Viewer` |
| TST-01 | S2 | Process | No tests on any risky path; e2e needs a live DB |
| TST-02 | S2 | Process | No `prisma/migrations`, no CI |
| TST-03 | S3 | Process | No graceful shutdown hooks |

---

## 1. Security & Authentication

### SEC-01 — Verification token is generated and then thrown away · **S1**

**Where:** `src/auth/auth.service.ts:79-91`, `src/auth/email.service.ts:9-12`, `src/auth/auth.service.ts:104-106`

**Impact:** `register()` creates an `EmailVerificationToken` row inside the transaction, then calls `sendVerification(user.email)` — which only writes a log line containing the address. The token is never rendered, never returned, never emailed. Because `login()` rejects any account where `isEmailVerified === false`, **every self-registered user is permanently locked out** unless an admin flips the flag via `PATCH /admin/users/:userId`. The same gap applies to password reset (`sendPasswordReset`), so a forgotten password is unrecoverable.

The `// Never log the token` comment is correct — the fix is not to leak the token, it is to deliver it.

**Required change:**

1. Change `EmailService` to accept the token and build a link:
   ```ts
   sendVerification(email: string, token: string): Promise<void>;
   sendPasswordReset(email: string, token: string): Promise<void>;
   ```
2. Introduce a narrow transport port so a real provider can be swapped in without touching `AuthService`:
   ```ts
   export interface MailTransport {
     send(to: string, subject: string, body: string): Promise<void>;
   }
   ```
   Register `LocalLogTransport` (logs the *link*, gated to `NODE_ENV !== 'production'`) under `MAIL_TRANSPORT`; fail startup in production when no real transport is configured, matching the `jwtSecret()` pattern.
3. Do not `await` delivery on the request path — a slow provider must not turn `POST /auth/register` into a timeout, and a provider failure must not roll back a committed account. Wrap in a queue or fire-and-forget with error logging (mirror `NotificationsService.create`, `src/notifications/notifications.service.ts:24-38`).
4. Add a resend endpoint (`POST /auth/verification/resend`, throttled) — without it, an expired 24h token is a permanent lockout.

**Acceptance test:** a unit test on `AuthService.register` asserting the transport receives a non-empty token that matches the persisted `EmailVerificationToken.token`; a second test asserting transport failure leaves the user row committed.

---

### SEC-02 — JWT claims are trusted; role changes, deletion, and password reset do not invalidate · **S1**

**Where:** `src/auth/strategies/jwt.strategy.ts:17-19`, `src/auth/guards/roles.guard.ts:25-29`, `src/auth/auth.service.ts:157-176`, `src/auth/jwt.config.ts:29-31`

**Impact:** `validate()` returns `{ id: payload.sub, role: payload.role }` straight from the token with no database read. Consequences:

- A demoted `ADMIN` keeps admin rights (`RolesGuard` reads the token's `role`) for the full token lifetime — default `7d`.
- A deleted user keeps access; `requireMembership` etc. will 404 but global routes still authenticate.
- A user whose `isEmailVerified` was reset (see `SEC-01` / admin action) keeps access.
- `resetPassword` updates `passwordHash` but leaves every issued token valid — a stolen token survives a password reset.
- Sockets do the opposite (`src/auth/socket-auth.service.ts:57-63` re-reads the row and rejects unverified/deleted accounts), so HTTP and WS disagree about the same user on the same token.

This is the largest security asymmetry in the codebase.

**Required change (pick one; the first is the minimum):**

1. **Re-authoritative lookup per request.** Inject `PrismaService` into `JwtStrategy` and verify the row:
   ```ts
   async validate(payload: JwtPayload): Promise<AuthUser> {
     const user = await this.prisma.user.findUnique({
       where: { id: payload.sub },
       select: { id: true, role: true, isEmailVerified: true, tokenVersion: true },
     });
     if (!user?.isEmailVerified) throw new UnauthorizedException();
     if (payload.ver !== user.tokenVersion) throw new UnauthorizedException();
     return { id: user.id, role: user.role };
   }
   ```
   `JwtStrategy` lives in `AuthModule`; `PrismaModule` is `@Global()` so injection works without new imports.
2. **Add `tokenVersion Int @default(0)` to `User`** and include it in the signed payload. Increment it on password reset, role change (`AdminService.updateUser`), and account deletion. This is what makes revocation actually work; option 1 alone does not invalidate anything.
3. Shrink `JWT_EXPIRES_IN` default from `7d` to `15m` and add a refresh token, or accept the `tokenVersion` check as the revocation mechanism and document the trade-off.

**Note on cost:** one indexed primary-key lookup per request. Acceptable for this workload; if it becomes hot, cache `id → {role, ver}` in-process with a short TTL invalidated on write.

**Acceptance test:** test that a token signed before `updateUser({ role: 'STUDENT' })` is rejected (or downgraded) afterwards; test that a token signed before `resetPassword` is rejected afterwards; test that a token for a deleted user is rejected.

---

### SEC-03 — Unbounded multipart upload is buffered before any size check · **S1**

**Where:** `src/resources/resources.controller.ts:90`, `src/resources/file-validation.ts:39-43`

**Impact:** `@UseInterceptors(FileInterceptor('file'))` has no `limits`, so Nest/Multer uses memory storage with **no cap**. `validateUpload()` checks `file.size > MAX_FILE_SIZE` only after the entire body has been accepted and buffered. A single request can exhaust the process heap; a handful in parallel is a trivial OOM kill.

**Required change:**

```ts
@UseInterceptors(
  FileInterceptor('file', {
    limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 20, parts: 25 },
  }),
)
```

Keep the service-side check as defence in depth (it also protects non-HTTP callers). `MAX_FILE_SIZE` is already exported from `file-validation.ts:5`.

**Acceptance test:** a supertest case posting a 21 MB buffer returns `413` (or the mapped `400`) without allocating a full read; unit test asserting the interceptor options object contains `limits.fileSize`.

---

### SEC-04 — Zip decompression bomb in DOCX/PPTX extraction · **S1**

**Where:** `src/resources/text-extraction.service.ts:36-49`

**Impact:** `new AdmZip(buffer)` then `getData()` on every matching entry, with no bound on entry count or inflated size. A 20 MB zip can inflate to multiple gigabytes. Extraction runs synchronously on the request path inside `upload()`, so this stalls the event loop for the whole instance, not just the uploading user.

**Required change:**

1. Before inflating: reject when `zip.getEntries().length > 512`, and sum `entry.header.size` (declared uncompressed size) — reject if the total exceeds e.g. 50 MB, and if any single entry exceeds the remaining budget.
2. Read entries through a capped stream (`entry.getData()` only after the size gate; never `getData()` on an entry that failed the gate).
3. Move extraction off the request path (worker thread or queue job). If that is too large a change for this pass, at minimum wrap it in `await new Promise(setImmediate)` between entries so other requests can be served.
4. Apply the same cap to `pdf-parse` by rejecting PDFs whose extracted text exceeds a character budget, since a pathological PDF has the same effect.

**Acceptance test:** a crafted zip with 1000 tiny entries and a declared-inflated-size bomb is rejected before `getData()` is called (spy on `AdmZip.prototype.getData`).

---

### SEC-05 — `@Type(() => Boolean)` inverts every `?flag=` query parameter · **S2**

**Where:** `src/admin/dto/admin.dto.ts:26, 52, 64, 83, 90, 113, 125, 148`, `src/notifications/notifications.controller.ts:55`

**Impact:** `Boolean('false') === true`. Therefore:

| Request | Actual behaviour |
|---|---|
| `GET /admin/users?isEmailVerified=false` | lists **verified** users |
| `GET /admin/discussions?isHidden=false` | lists **hidden** discussions |
| `GET /admin/workspaces?isLocked=false` | lists **locked** workspaces |
| `GET /admin/mentors?isActive=false` | lists **active** mentors |
| `GET /notifications?unreadOnly=false` | returns **unread only** |
| `PATCH /admin/discussions/:id` body `{"isHidden":"false"}` | **hides** it |

The moderator sees the opposite of what they asked for, and a "unhide" action can hide content. This is both a correctness bug and a security-relevant one (hidden/abusive content stays visible when an admin believes it is filtered).

**Required change:** the correct helper already exists — `toBool` in `src/mentoring/dto/profile.dto.ts:22-26`. Move it to `src/common/transforms.ts`, export it, and replace **every** `@Type(() => Boolean)` with `@Transform(toBool)`.

```ts
export const toBool = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value; // let @IsBoolean produce the validation error
};
```

**Acceptance test:** table-driven test over each DTO asserting `plainToInstance(Dto, { flag: 'false' }).flag === false` and `'true' → true` and `'yes' → 'yes'` (so validation rejects it). This test must fail before the fix.

---

### SEC-06 — No security headers · **S2**

**Where:** `src/main.ts:7-19`

**Impact:** no `helmet`, no `X-Content-Type-Options: nosniff`, no `X-Frame-Options`, no HSTS. Downloads already force `Content-Disposition: attachment` (`src/resources/resources.controller.ts:242`), which is the primary defence for stored user files — but a stored file served under a guessed content type without `nosniff` is a well-known XSS vector on permissive clients.

**Required change:** `app.use(helmet({ contentSecurityPolicy: false }))` before CORS, plus a defence-in-depth `res.setHeader('X-Content-Type-Options', 'nosniff')` on the download handler. Add `app.enableShutdownHooks()` here too (see `TST-03`).

**Acceptance test:** e2e asserts `x-content-type-options: nosniff` on `GET /resources/:id/download`.

---

### SEC-07 — Per-IP throttle without `trust proxy`; expensive routes share one budget · **S2**

**Where:** `src/app.module.ts:24`, `src/main.ts` (no `trust proxy`), `src/resources/resources.controller.ts:88`

**Impact:** `ThrottlerModule` keys on `req.ip`. Behind any reverse proxy / load balancer, `req.ip` is the proxy address, so **all users share a single 100 req/min budget** — a global DoS by one client, and legitimate users get 429s. Conversely, if `trust proxy` is set blindly, `X-Forwarded-For` becomes spoofable and the limit is bypassable.

Meanwhile `POST /resources` — the most expensive route (20 MB buffer + text extraction + TF-IDF over 500 docs + storage write) — inherits the same 100/min budget as `GET /notifications`.

**Required change:**

1. Set `app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 0))` explicitly; document it in `.env.example`. Do not use `true`.
2. Add per-route throttles: `@Throttle({ default: { limit: 5, ttl: 60_000 } })` on `POST /resources`, tighter limits on `POST /auth/*` (already present), and a per-user (not per-IP) key for authenticated routes.
3. Consider a Redis-backed throttler storage before horizontal scaling; the in-memory store is per-instance.

**Acceptance test:** e2e with `TRUST_PROXY_HOPS=1` and two distinct `X-Forwarded-For` values asserting independent budgets; test that the 6th upload in a minute returns 429.

---

### SEC-08 — Account enumeration on register · **S2**

**Where:** `src/auth/auth.service.ts:52-62`

**Impact:** `POST /auth/register` returns `409 "Email already registered"` vs `"Student ID already registered"`, which is a direct oracle for whether an address or matric number exists. `forgotPassword` is correctly generic (`:135-142`) — the register path was not given the same treatment.

**Required change:** return a generic conflict (`"Account already exists"`) and send a "someone tried to register with your email" message to the existing owner instead of leaking it in the response. Keep the distinct `studentId` check as a separate, generic 409 if the product requires it — but the email oracle is the one that matters.

**Note:** registration is rate-limited to 5/min/IP (`src/auth/auth.controller.ts:27`), which reduces but does not eliminate feasibility.

**Acceptance test:** registering a duplicate email and a duplicate student ID produce byte-identical response bodies.

---

### SEC-09 — CORS misconfiguration fails closed but silently · **S3**

**Where:** `src/common/cors.ts:1-6`, `src/main.ts:16`, both gateways (`src/workspaces/workspace.gateway.ts:22-26`, `src/notifications/notifications.gateway.ts:17-20`)

**Impact:** when `CORS_ORIGIN` is unset, `corsOrigins()` returns `[]` and every cross-origin request (including every socket handshake) is refused with no diagnostic. Safe failure mode, opaque debugging.

**Required change:** validate at startup in `main.ts` — if `NODE_ENV === 'production'` and `corsOrigins()` is empty, throw with a clear message (same pattern as `jwtSecret()`). Also reject `*` explicitly, because `credentials: true` with a wildcard is invalid and browsers will refuse it.

**Acceptance test:** booting with `NODE_ENV=production` and no `CORS_ORIGIN` throws before `listen()`.

---

### SEC-10 — File type validated by extension + declared MIME only · **S3**

**Where:** `src/resources/file-validation.ts:45-56`

**Impact:** the declared `mimetype` is attacker-controlled; a polyglot file with a `.pdf` extension and `application/pdf` MIME passes. The consequence is currently limited (files are never executed, never served inline, and the key is server-generated), so this is **not** an S1 — but it does mean `TextExtractionService` receives arbitrary bytes for a parser (see `SEC-04`).

**Required change:** read the first bytes and check magic numbers for the four allowed types (`%PDF-`, `PK\x03\x04` for OOXML, and for CSV/TXT reject NUL bytes / non-UTF8). Fail with the existing `BadRequestException`. Do not pull in a dependency for this — it is ~20 lines.

**Explicitly accepted risk:** no OCR, no antivirus, no content moderation of documents. Document this in `README.md` rather than leaving it implicit.

---

### SEC-11 — Health endpoint discloses version and timezone · **S3**

**Where:** `src/admin/admin.service.ts:87-99`

**Impact:** admin-only, so low. `nodeVersion` and the resolved timezone help an attacker fingerprint the deployment once inside. `memory` and `uptime` are useful operationally.

**Required change:** keep `status`, `uptimeSeconds`, `memory`; drop `nodeVersion` and `timezone` from the response (log them instead), or gate behind a stricter scope. Add a real dependency check (DB ping: `this.prisma.$queryRaw\`SELECT 1\``) — a health endpoint that reports `ok` while the DB is down is misleading.

**Acceptance test:** extend `src/admin/admin.service.spec.ts:65-74` to assert `nodeVersion` is absent and that a rejecting `$queryRaw` yields `status: 'degraded'`.

---

## 2. Data Integrity & Correctness

### INT-01 — Two divergent "end program" implementations · **S1**

**Where:** `src/mentoring/mentoring-space.service.ts:150-193` vs `src/mentoring/mentoring-request.service.ts:455-491`

**Impact:** the same user action reaches two different code paths with different side effects.

| Side effect | `POST /mentoring/spaces/:id/end` | `PATCH /mentoring/requests/:id {action:"COMPLETE"}` |
|---|---|---|
| Workspace → `COMPLETED` | ✅ (claim-guarded) | ✅ (unguarded) |
| Request → `COMPLETED` | ✅ | ✅ |
| `endReason` recorded | ✅ | ❌ |
| `endedById` recorded | ✅ | ✅ |
| `completedMentorships` incremented | ✅ | ❌ |
| Badge evaluation | ✅ | ❌ |
| `MENTORING_CLOSED` notification | ✅ | ❌ |

So a mentor who completes via the request endpoint silently never earns `MENTOR_FIVE_COMPLETED`, and the mentee is never notified. Mentor capacity accounting drifts.

**Required change:** one private `closeProgram(tx, spaceId, actorId, reason)` owning the transaction and every field write; both entry points call it, then run the post-commit side effects from a single `afterProgramClosed()` (badges + notification). Accept that `COMPLETE` has no reason — pass a default (`"Program completed"`) rather than skipping the column.

**Acceptance test:** parameterised test asserting both endpoints produce identical `mentoringWorkspace` state, `completedMentorships`, badge set, and notification count.

---

### INT-02 — `MentoringExpiryService.sweep()` is never called · **S1**

**Where:** `src/mentoring/mentoring-expiry.service.ts:22`, `src/mentoring/mentoring.module.ts:34,36`

**Impact:** the service is registered and exported, and a repo-wide search finds **zero** call sites besides the module. There is no `@nestjs/schedule` dependency in `package.json`. Therefore:

- `PROPOSED` sessions whose `scheduledAt` has passed never become `EXPIRED`.
- The 24h and 1h reminders never fire; `reminded24At` / `reminded1hAt` stay `NULL` forever.
- `MentoringSessionEventType.REMINDER_SENT` / `EXPIRED` are dead enum members.

This is a shipped feature that cannot work, and it is the reason `expireStale()` was bolted onto `MentoringRequestService` reads (`PRF-02`) — the request TTL got an opportunistic workaround, sessions did not.

**Required change:**

1. Add `@nestjs/schedule`; register `ScheduleModule.forRoot()` in `AppModule`.
2. `@Cron(CronExpression.EVERY_10_MINUTES)` on a thin wrapper that guards with a module-level in-flight flag (the comment at `:21` claims "overlapping runs are safe" — they are, because every claim is an `updateMany`, but avoiding the overlap is still cheaper).
3. Add a one-shot sweep on bootstrap so a restart after downtime catches up.
4. Do the same for request expiry, then delete the `expireStale()` calls from read paths.

**Acceptance test:** with `sweep()` invoked directly, a `PROPOSED` session in the past transitions to `EXPIRED`, writes one event, and notifies both participants exactly once when called twice.

---

### INT-03 — Member-capacity checks are not atomic · **S2**

**Where:** `src/workspaces/workspaces.service.ts:294-307` (join), `:335-351` (addMember), `src/mentoring/mentoring-request.service.ts:120-122`

**Impact:** `count()` then `create()` with no lock — two concurrent joins can both observe `199 < 200` and both insert. `MAX_MEMBERS = 200` is a policy invariant, not a suggestion. The same shape exists for mentor capacity on request creation (`activeMentees >= profile.maxMentees`), though `accept()` re-checks under `SELECT … FOR UPDATE` (`mentoring-request.service.ts:316`), so the final state is correct there — the pre-check is only a courtesy.

**Required change:** reuse the pattern already established in `accept()`: run the count and the insert inside one transaction, and either lock the parent row (`SELECT id FROM "Workspace" WHERE id = $1 FOR UPDATE`) or enforce with a conditional insert plus a post-insert recount that rolls back. Do this for `join`, `addMember`, and `changeRole`'s admin count (`:395-404`).

**Acceptance test:** two concurrent `join()` calls against a workspace at `MAX_MEMBERS - 1` result in exactly `MAX_MEMBERS` members (Promise.all in the test, real DB).

---

### INT-04 — `ensureChat` races into orphaned workspaces · **S2**

**Where:** `src/mentoring/mentoring-chat.service.ts:30-45`

**Impact:** two concurrent `overview()` reads (or `accept()` + `overview()`) both see `workspaceId === null`, both call `workspaces.createPrivate()`, and both insert a `Workspace` + two `WorkspaceMember` rows. Only one wins the `@unique` `workspaceId` update; the loser's rows leak permanently with no reference. The `catch` swallows the P2002 and returns `null`, so the leak is silent.

**Required change:** reserve before create:

```ts
const claimed = await this.prisma.mentoringWorkspace.updateMany({
  where: { id: space.id, workspaceId: null },
  data: { workspaceId: <newWorkspaceId> }, // generated up front
});
```
If `claimed.count === 0`, re-read and return the winner's id — do not create a second workspace. Alternatively create the workspace inside the same transaction as the claim, with the space row locked.

Also reconcile the leak: add a cleanup path or make the workspace creation part of the `accept()` transaction so a rollback takes it with it.

**Acceptance test:** two concurrent `ensureChat()` calls return the same id and leave exactly one `Workspace` row.

---

### INT-05 — `outsideAvailability` is computed and then discarded · **S2**

**Where:** `src/mentoring/mentoring-session.service.ts:80-141` (computed), `:540-555` (`view()` hardcodes `false`)

**Impact:** `create()` returns the truthful flag, but `list()`, `detail()`, `update()`, `respond()`, `confirm()` and `complete()` all build their response through `view()`, which hardcodes `outsideAvailability: false`. The field therefore reads `false` almost everywhere, which is worse than absent: a client cannot distinguish "checked and inside the mentor's slots" from "never checked".

**Required change:** either (a) compute it in `view()` for `PROPOSED`/`SCHEDULED` rows (one extra query per list — batch it: fetch the mentor's slots once for the space and check in memory), or (b) delete the field from the response contract and expose the mentor's published availability separately. Option (b) is cheaper and honest; pick it if no client depends on the flag.

Also `:81-97` calls `insideMentorSlot()` twice for the non-mentor path (once for the flag, once for the guard). Compute once.

**Acceptance test:** a session proposed outside slot hours reports `outsideAvailability: true` from both `create` and `detail`.

---

### INT-06 — Admin demotion race can leave zero admins · **S2**

**Where:** `src/admin/admin.service.ts:134-162`

**Impact:** `count({ role: 'ADMIN' })` then `update()` outside a transaction. Two admins demoting each other concurrently both see `admins === 2`, both proceed, and the system ends with zero admins — recovery requires direct DB access. `:142-150` guards the single-admin and self-demotion cases correctly in isolation.

**Required change:** wrap the count and update in one transaction and lock the admin set (`SELECT id FROM "User" WHERE role = 'ADMIN' FOR UPDATE`), or re-count inside the transaction after the update and roll back on zero. Same treatment for `setMentorActive` if the same invariant ever applies.

**Acceptance test:** two concurrent demotions of the last two admins leave exactly one admin.

---

### INT-07 — `User.points` has two sources of truth · **S3**

**Where:** `prisma/schema.prisma:163` (`@default(3)`), `src/auth/auth.service.ts:74-76`

**Impact:** the schema defaults to `3`, but `register()` explicitly writes `0` because "the WELCOME ledger row is the only source". Any user created outside `register` (seed, admin create, migration backfill) silently starts with 3 unearned points and no ledger row, so `balanceAfter` and the balance diverge from the first day.

**Required change:** make the column `@default(0)` and let `grantWelcome` be the sole writer, or keep the default and remove the `points: 0` override. Do not keep both. If you keep the default, add a `WELCOME` ledger row in the same migration.

**Acceptance test:** a user inserted via `prisma.user.create` with only required fields has `points` equal to the sum of their ledger rows.

---

### INT-08 — Author can edit a moderator-hidden discussion · **S3**

**Where:** `src/discussions/discussions.service.ts:446-457` (`requireOwnDiscussion`, no `isHidden` filter) vs `:435-444` (`requireVisible`, filters `isHidden: false`)

**Impact:** `PATCH /discussions/:id` on a hidden discussion succeeds. Whether that is intended (author can see and fix their own hidden post) is a product decision, but nothing documents it and the asymmetry with `requireVisible` looks accidental.

**Required change:** decide and document. If hidden content must be immutable to the author, add `isHidden: false` to the `findUnique`. If editing is allowed, add a comment and return `isHidden` in the author-facing detail so the client can show "under review".

**Acceptance test:** whichever behaviour is chosen is asserted explicitly.

---

## 3. Performance & Scalability

### PRF-01 — Upload duplicate detection loads and re-tokenizes the whole candidate set · **S2**

**Where:** `src/resources/resources.service.ts:147-162`, `src/resources/duplicate-check.ts:39-88`, `src/resources/similarity.ts:41-74`

**Impact (per upload):**

- Level 1/2 checks load **500 rows including full `extractedText`** before any comparison, so a 500×500 KB corpus is ~250 MB of text in memory.
- `buildTfidf()` returns `{ idf, vectors }`, but `findDuplicate` destructures only `idf` — the `vectors` map is built (tokenizing every document a second time) and discarded.
- `findDuplicate` then calls `vectorize()` on each of the 500 documents a **third** time.
- `sha256()` is computed in `resources.service.ts:147` and again in `duplicate-check.ts:44`.

**Required change:**

1. Stop loading 500 rows. `checksumSha256` is indexed (`schema.prisma:312`) — query it directly:
   ```ts
   const exact = await this.prisma.resource.findFirst({ where: { checksumSha256: checksum }, select: { id: true, title: true } });
   ```
   Add `@@index([canonicalHash])` and do the same for level 2.
2. For level 3, keep the window but select **only** `id, title, extractedText` and cap `extractedText` length on write (store first N KB); make `buildTfidf` return only `idf` (delete the `vectors` field — nothing reads it).
3. Compute the checksum once and pass it in.
4. Move the whole check to a queue if upload volume grows; it is CPU-bound and blocks the event loop.

**Acceptance test:** a benchmark/assertion that `findDuplicate` is not called with more than N candidates and that `buildTfidf` is invoked once per upload; a test that a level-1 duplicate is detected without loading `extractedText`.

---

### PRF-02 — `GET` handlers mutate state · **S2**

**Where:** `src/mentoring/mentoring-space.service.ts:96-121` (`ensureChat` inside `overview`), `src/mentoring/mentoring-space.controller.ts:109-115`, `src/mentoring/mentoring-request.service.ts:179, 213, 250` (`expireStale` on every list/stats/detail)

**Impact:**

- `GET /mentoring/spaces/:id` performs a create-or-update (`ensureChat`) plus five queries. `GET /mentoring/spaces/:id/resources` calls `overview()` and discards everything except `.resources` — six queries and a write to return one list.
- `expireStale()` loops up to 100 rows with a serial `await` per row, each creating a notification (and a socket emit). A `GET /mentoring/requests/stats` can therefore perform 100+ writes and block for seconds.

Reads should not write. This also makes caching impossible and turns any read-only role (analytics, admin) into a writer.

**Required change:** delete both write-paths from reads. `ensureChat` runs from `accept()` (already does) plus the scheduled sweep; `expireStale` becomes part of the cron from `INT-02`. Give `/spaces/:id/resources` its own query against `resourceLinks()` (already private, `:461-491`) instead of calling `overview()`.

**Acceptance test:** `GET /mentoring/spaces/:id` issues zero `create`/`update` Prisma calls (spy assertion).

---

### PRF-03 — Serial notification fan-out · **S3**

**Where:** `src/mentoring/mentoring-request.service.ts:525-527`, `src/mentoring/mentoring-safety.service.ts:59-67`, `src/mentoring/mentoring-badge.service.ts:117-126`, `src/mentoring/mentoring-expiry.service.ts:70-78, 134-142`

**Impact:** each recipient is `await`ed in sequence, and each `create()` also awaits a socket emit. Reporting to 50 admins = 50 round-trips.

**Required change:** `createMany` for the DB rows, then a single grouped emit per user (or one emit to an admin room). Alternatively `Promise.allSettled` when per-row sockets are required. Keep the "fan-out must never fail the action" contract (`src/notifications/notifications.service.ts:23`).

**Acceptance test:** 3 recipients produce 3 rows with one `createMany` call.

---

### PRF-04 — `contains` search has no supporting index · **S3**

**Where:** `src/resources/resources.service.ts:354-357`, `src/discussions/discussions.service.ts:388-393`, `src/workspaces/workspaces.service.ts:650-656`, `src/mentoring/mentoring-profile.service.ts:638-646`, `src/admin/admin.service.ts:108-116, 166-175, 246-253`

**Impact:** `{ contains: q, mode: 'insensitive' }` compiles to `ILIKE '%q%'` — a sequential scan with per-row `lower()`. Fine at 1k rows, linear-slow at 1M.

**Required change:** enable `pg_trgm` and add GIN indexes on the searched columns (`Discussion.title`, `Discussion.content`, `Resource.title`, `Resource.description`, `Workspace.name`, `Workspace.description`, `User.fullName`, `User.email`, `User.studentId`). Or move search to a `tsvector` column with a `GIN` index. Do this in a real migration (`TST-02`).

**Acceptance test:** `EXPLAIN` shows a bitmap index scan for a typical query.

---

### PRF-05 — SHA-256 computed twice per upload · **S3**

**Where:** `src/resources/resources.service.ts:147` and `src/resources/duplicate-check.ts:44`

**Impact:** hashing a 20 MB buffer twice per upload. Trivial fix, but it also means the two call sites could diverge if one is later changed.

**Required change:** compute once in `upload()` and pass the digest into `findDuplicate(buffer, text, candidates, checksum)`; delete the internal recomputation.

---

## 4. Architecture & Maintainability

### ARC-01 — Six copies of pagination · **S2**

**Where:**

| Location | Shape |
|---|---|
| `src/discussions/discussions.service.ts:56-58` | `pagination()` |
| `src/admin/admin.service.ts:75-81` | `paging()` + `meta()` |
| `src/workspaces/workspaces.service.ts:195-202` | inlined object |
| `src/notifications/notifications.service.ts:52-55` | inlined object |
| `src/mentoring/mentoring-request.service.ts:193-208` | inlined object |
| `src/mentoring/mentoring-profile.service.ts:369-379` | inlined object |

`PersonalizationService.fallbackMeta` (`src/personalization/personalization.service.ts:192-201`) is a seventh, subtly different variant.

**Impact:** `totalPages` rounding, default `limit`, and `meta` key names can drift per endpoint, and a client cannot rely on a single response envelope.

**Required change:** one `src/common/pagination.ts` exporting `parsePage(query)` and `buildMeta(page, limit, total)`; make `personalization.paginate`/`fallbackMeta` delegate to it. Replace all seven.

**Acceptance test:** a single test asserting every list endpoint returns `{ page, limit, total, totalPages }` with the same types.

---

### ARC-02 — Declared constants are unused; literals are duplicated · **S3**

**Where / impact:**

| Constant | Declared | Reality |
|---|---|---|
| `MAX_MESSAGE_LENGTH = 4000` | `src/workspaces/workspace.policy.ts:5` | `src/workspaces/workspaces.service.ts:611` hardcodes `4000` |
| `MENTOR_CONTEXT_TAG_LIMIT = 10` | `src/personalization/personalization.constants.ts:8` | `mentoring-profile.service.ts:298, 478` hardcode `10` |
| `MAX_EXPERTISE_TAGS = 5` | `mentoring.constants.ts:4` | DTO hardcodes `@ArrayMaxSize(5)` |
| `MIN_SESSION_MINUTES` / `MAX_SESSION_MINUTES` | `:9,10` | DTO hardcodes `@Min(15) @Max(480)` |
| `REVIEW_MIN` / `REVIEW_MAX` | `:12,13` | DTO hardcodes `@Min(1) @Max(5)` |
| `MENTORING_TIMEZONE` | `:1` | `mentoring-profile.service.ts:278` hardcodes `'Asia/Kuala_Lumpur'` |
| `SIMILAR_SESSION_WINDOW_HOURS` | `:11` | unused |
| `MAX_INTERESTS` / `MAX_CONTENT_TAGS` | `tags.ts:2-3` | used only inside `tags.ts` |

**Impact:** a constant nothing reads advertises an invariant that is not enforced. Someone changes `MAX_SESSION_MINUTES` and sessions are still capped at 480.

**Required change:** wire each one into its DTO/validation site, or delete it. Do not leave a third state.

---

### ARC-03 — Prisma queries inside a controller · **S3**

**Where:** `src/mentoring/mentoring-admin.controller.ts:41-96`

**Impact:** this is the only controller that injects `PrismaService` and hand-rolls queries, including a side effect (`mentoringProfile.updateMany` on `ACTIONED`) and a notification. It is also the only controller with **zero** Swagger decorators, so it is absent from `/docs`. Every other module routes through a service.

**Required change:** move the reports list and `decide()` into `AdminService` (or a new `MentoringAdminService`), add Swagger decorators and a shared `@ApiTags`, and add `ParseUUIDPipe` already present — keep it.

---

### ARC-04 — `SocketAuthService` is instantiated per module · **S3**

**Where:** `src/workspaces/workspaces.module.ts:17`, `src/notifications/notifications.module.ts:11`

**Impact:** two instances, each with its own `timers` map (`src/auth/socket-auth.service.ts:29`). Today each gateway only touches its own namespace's sockets, so nothing breaks. A third namespace gets a third copy and the "one implementation, so HTTP and sockets verify identically" comment becomes false in practice.

**Required change:** provide and export `SocketAuthService` from `AuthModule` (it depends only on `JwtService` and `PrismaService`), and import `AuthModule` in both feature modules. Also move the per-socket timer from a `Map` on the service into `socket.data` cleanup to remove the module-lifetime leak if `forget()` is ever missed.

---

### ARC-05 — Services at 500–736 lines with 6–8 responsibilities · **S3**

**Where:** `src/workspaces/workspaces.service.ts:736`, `src/mentoring/mentoring-profile.service.ts:710`, `src/mentoring/mentoring-session.service.ts:694`, `src/mentoring/mentoring-request.service.ts:551`, `src/mentoring/mentoring-space.service.ts:526`

**Impact:** none of these has crossed the ~1000-line signal yet, but each is heading there and mixes concerns: `workspaces.service.ts` alone covers CRUD, membership, role policy (duplicated with `workspace.policy.ts`), ownership transfer, activity log, cursor messaging, projection, and broadcaster wiring. Every new feature adds a branch to an already-dense file.

**Required change:** **decompose before adding.** Suggested cuts: `workspace-membership.service.ts` (join/add/changeRole/remove/transfer), `workspace-messages.service.ts` (messages/createMessage/cursor), `mentoring-review.service.ts` (reviewSession/reviewProgram/writeReview + the rating aggregate). Do this as a separate commit from behaviour changes.

**Policy:** any diff that pushes one of these past 800 lines must include an extraction in the same PR.

---

### ARC-06 — Dead artifacts and near-duplicates · **S3**

**Where:**

- `src/mentoring/mentoring-profile.service.ts:710` — `export type { MentoringLevel }` (re-export of a Prisma enum, nothing imports it).
- `src/points/points.service.ts:10` — re-exports constants that callers import directly from `points.constants` (`resources.service.ts:14-17` imports from both).
- `src/discussions/discussions.service.ts:45-48` — `Viewer.role: string`, while `src/resources/resources.service.ts:52-55` declares a second, structurally identical `Viewer` with `Role`.
- `src/auth/auth.service.ts:178-183` — `toSafeUser()` strips fields with `void` no-ops while `SAFE_USER_SELECT:22-36` independently defines the same projection; the two lists must be kept in sync by hand.
- `src/mentoring/mentoring-expiry.service.ts:14` — `logger` declared, never used.
- `src/app.service.ts` / `src/app.controller.ts` — still the `'Hello World!'` starter.
- `README.md` — untouched Nest boilerplate; no mention of auth flow, points ledger, socket namespaces, or `SWAGGER_ENABLED`.

**Required change:** one shared `Viewer` in `src/common/`; derive `SafeUser` from `Prisma.UserGetPayload<{ select: typeof SAFE_USER_SELECT }>` and delete `toSafeUser`; delete unused re-exports and the unused logger; replace the banner with a real build/health response or drop the route; rewrite the README sections that matter.

---

## 5. Testing & Operations

### TST-01 — No tests on any risky path · **S2**

**Where:** `src/**/*.spec.ts` (17 files)

**Current coverage:** pure helpers (`tags`, `similarity`, `mentoring.time`, `mentoring.util`, `personalization.util`) and one happy-path service per module. **Zero** tests for:

- `AuthService` — registration transaction, verification, the lockout path in `SEC-01`.
- `PointsService` — the ledger and the `balanceAfter` backfill (`src/points/points.service.ts:88-91`).
- `MentoringRequestService`, `MentoringSessionService`, `MentoringSpaceService`, `MentoringExpiryService` — i.e. every place where the concurrency claims (`FOR UPDATE`, `updateMany` claims) and `INT-01`/`INT-02` live.
- `SocketAuthService` beyond `extractToken`.
- Any controller or guard.

`test/app.e2e-spec.ts:11-17` boots the full `AppModule`, which requires a live `DATABASE_URL` **and** `JWT_SECRET` (thrown at module load by `jwt.config.ts:11`). It is not gated, so `npm run test:e2e` cannot run in CI as-is.

**Required change:** for every `S1`/`S2` fix above, add the acceptance test named in its section **before** or with the fix. Then run the mutation check: invert one condition the fix introduces (drop a negation, swap `&&`/`||`), confirm the suite goes red, restore. A mutation that stays green is a missing test, not a passing one. Gate the e2e suite behind an env flag (`RUN_E2E=1`) and provide a `docker compose` Postgres for it.

---

### TST-02 — No migrations, no CI · **S2**

**Where:** `prisma/` contains only `schema.prisma`; no `.github/`.

**Impact:** `prisma migrate dev` was never committed, so the schema cannot be applied reproducibly to a fresh environment and there is no review trail for schema changes. Combined with `INT-07` (default value) and `PRF-04` (indexes), schema drift is guaranteed. No CI means nothing enforces `lint`/`build`/`test` before merge.

**Required change:** `npx prisma migrate dev --name init` and commit `prisma/migrations/`; add `prisma migrate deploy` to the start script or deploy pipeline. Add a minimal CI workflow running `npm ci`, `npm run lint`, `npm run build`, `npm test`, and `npm run test:e2e` against a service Postgres.

---

### TST-03 — No graceful shutdown · **S3**

**Where:** `src/main.ts:7-19`; `src/prisma/prisma.service.ts:13-15` implements `onModuleDestroy`, but it is never invoked.

**Impact:** `PrismaService.onModuleDestroy` calls `$disconnect()`, but without `app.enableShutdownHooks()` Nest never runs it on `SIGTERM`. Sockets are not closed cleanly and in-flight queries are dropped on every deploy.

**Required change:**

```ts
app.enableShutdownHooks();
// and close socket.io explicitly
await app.close();
```

on `SIGTERM`/`SIGINT` with a drain timeout.

---

## Implementation order

Sequenced by exploitability × blast radius. Do not reorder without recording why.

**Pass 1 — reachable holes (do these first, in this order)**

1. `SEC-05` — one shared transform; removes an admin-filter inversion. Cheapest high-impact fix in the repo.
2. `SEC-03` — one interceptor option; removes an OOM vector.
3. `SEC-04` — bound the unzip; removes an event-loop stall.
4. `SEC-02` — per-request claim validation + `tokenVersion`. This is the structural auth fix; everything else in auth depends on it.
5. `SEC-01` — deliver the token + resend endpoint. Needs `SEC-02` first so a resent/rotated token is the only valid one.

**Pass 2 — correctness that affects users and money**

6. `INT-01` — merge the two termination paths.
7. `INT-02` — schedule the sweep; then delete `expireStale()` from reads (`PRF-02`).
8. `INT-04`, `INT-03`, `INT-06` — apply the claim-then-act pattern to chat provisioning, membership, admin demotion.
9. `INT-05` — make `outsideAvailability` honest or remove it.

**Pass 3 — hardening and cost**

10. `SEC-06`, `SEC-07`, `SEC-09` — headers, proxy trust, per-route throttles, startup CORS validation.
11. `SEC-08`, `SEC-10`, `SEC-11` — enumeration, magic bytes, health payload.
12. `PRF-01`, `PRF-05` — duplicate-check rewrite (single hash, indexed exact match, trim the TF-IDF).
13. `PRF-03`, `PRF-04` — batch notifications, add trigram/GIN indexes in the new migration.

**Pass 4 — structure (separate commits, no behaviour change)**

14. `ARC-01` — one pagination helper.
15. `ARC-02` — wire or delete every constant.
16. `ARC-03`, `ARC-04` — move Prisma out of the admin controller; export `SocketAuthService` from `AuthModule`.
17. `ARC-06` — shared `Viewer`, derive `SafeUser`, delete dead exports, rewrite README.
18. `ARC-05` — extract the three sub-services **before** any further feature work in those files.

**Pass 5 — gates**

19. `TST-02` — `prisma migrate` + CI.
20. `TST-01` — backfill the acceptance tests from every item above; run the mutation check.
21. `TST-03` — shutdown hooks.

---

## Explicitly out of scope (accepted for this pass)

Recorded so the implementing agent does not expand the task:

- Real email provider integration (the transport port in `SEC-01` is the seam).
- Magic-byte sniffing beyond `SEC-10`'s ~20 lines; no antivirus.
- OCR for scanned PDFs, and any change to the TF-IDF scoring model beyond `PRF-01`'s bounded window.
- Multi-instance scaling: the throttler store and the socket adapter are in-memory. Note it in the README; do not build Redis now.
- Content moderation beyond the existing `isHidden` flags.
- Rate limiting per user ID on sockets beyond `workspace.policy.ts`'s existing 30/min budget.

---

## Pre-existing state the implementer should know

- The working tree is dirty: 13 modified files plus untracked `src/common/swagger/`, `src/**/dto/*-response.dto.ts`, `.agents/`, `skills-lock.json`. The Swagger work is unrelated to this review — **split it into its own commit/PR before starting**, or every `git blame` in this pass will be noise.
- `.agents/` and `skills-lock.json` look like local tooling artifacts. Confirm whether they belong in the repo before committing.
- `tsconfig.json` sets `noImplicitAny: false` and `strictBindCallApply: false`. `strict` is off, so `strictNullChecks` is doing the heavy lifting alone. Tightening it is worthwhile but would surface a large diff — do it as a separate change, not inside a security pass.
- `eslint.config.mjs` runs `recommendedTypeChecked` but leaves `no-explicit-any` off and downgrades `no-floating-promises` to `warn`. Several socket handlers rely on `void promise` by hand (`workspace.gateway.ts:47-53`). Leave as-is; do not turn these to `error` in this pass.
