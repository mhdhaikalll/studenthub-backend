# StudentHub API

Backend for a student community platform: academic resource sharing, Q&A
discussions, peer mentoring and collaboration workspaces, with a points economy
that stops knowledge hoarding.

Built with NestJS 11, Prisma 6, PostgreSQL 16, Redis 7, BullMQ and Socket.IO.

Part of **StudentHub**, which is four repositories:

| Repository | Role |
| --- | --- |
| [`studenthub-frontend`](https://github.com/mhdhaikalll/studenthub-frontend) | Vue 3 PWA |
| **`studenthub-backend`** (this one) | NestJS API |
| [`studenthub-chatbot`](https://github.com/mhdhaikalll/studenthub-chatbot) | FastAPI assistant and digest companion; reads this API with the student's own token |
| [`studenthub-infrastructure`](https://github.com/mhdhaikalll/studenthub-infrastructure) | Docker Compose, nginx, backups, monitoring; builds and runs this image |

## Modules

| Module            | Responsibility                                                      |
| ----------------- | ------------------------------------------------------------------- |
| `auth`            | Register, login, email verification, password reset, JWT guards     |
| `users`           | Own profile, public profiles, interest tags                         |
| `discussions`     | Q&A threads, comments, voting, personalized feed                    |
| `resources`       | Uploads, three-level duplicate detection, bookmarks, paid downloads |
| `mentoring`       | Mentor discovery, requests, sessions, goals, reviews, badges        |
| `workspaces`      | Group spaces, roles, real-time chat                                 |
| `notifications`   | In-app notifications, Socket.IO delivery                            |
| `planner`         | Personal tasks, deadline reminders, unified task + session agenda   |
| `personalization` | Shared tag-affinity scorer used by every ranked feed                |
| `points`          | Balance and append-only ledger                                      |
| `storage`         | Swappable object storage: local disk or Cloudflare R2               |
| `badges`          | Badge catalogue and counters (mentoring and general achievements)   |
| `push`            | Web Push subscriptions, BullMQ delivery through the push relay      |
| `admin`           | System page (probes, host, containers, traffic, backups, build, migrations), user roles, moderation |
| `reports`         | One report flow for discussions, resources, workspaces, mentoring   |
| `observability`   | Prometheus metrics (`/metrics` on a separate internal port), build info |
| `prisma`, `redis` | Shared database and Redis clients                                   |

`push-worker/` is a small Cloudflare Worker (`studenthub-push-relay`) that signs
and forwards Web Push messages.

## Requirements

- Node.js 22+ and npm
- PostgreSQL 16 and Redis 7 (`docker compose up -d` in this folder starts both)

## Setup

```bash
npm ci
cp .env.example .env      # then fill in the values
docker compose up -d      # local PostgreSQL + Redis
```

Generate the Prisma client and apply migrations:

```bash
npm run prisma:generate
npm run prisma:migrate
```

## Run

```bash
npm run start:dev     # watch mode
npm run start         # once
npm run start:prod    # requires npm run build first
```

The API listens on `PORT` (default `3000`).

## Configuration

All settings come from `.env`; see `.env.example` for the annotated list. The
ones that matter:

| Variable            | Purpose                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | PostgreSQL connection string                                                                  |
| `JWT_SECRET`        | Token signing key; must be 16+ chars and is rejected in production if left at the placeholder |
| `JWT_EXPIRES_IN`    | Access token lifetime, default `7d`                                                           |
| `CORS_ORIGIN`       | Comma-separated allow-list shared by HTTP and both Socket.IO namespaces                       |
| `APP_URL`           | Base URL used to build verification and reset links                                           |
| `UPLOAD_DIR`        | Local storage root; never served statically                                                   |
| `STORAGE_DRIVER`    | `local` (default) or `r2`                                                                     |
| `R2_*`              | Endpoint, bucket and credentials, required when `STORAGE_DRIVER=r2`                           |
| `SWAGGER_ENABLED`   | Serve the OpenAPI docs; on outside production by default                                      |
| `SMTP_URL`          | SMTP relay; a Gmail App Password URL works (`smtp://user:app-password@smtp.gmail.com:587`)    |
| `MAIL_FROM`         | Envelope sender for verification, reset and notification mail                                 |
| `VAPID_PUBLIC_KEY`  | Web Push public key; the frontend's `VITE_VAPID_PUBLIC_KEY` must be the same value            |
| `VAPID_PRIVATE_KEY` | Web Push signing key. Secret; rotating it orphans every existing subscription                 |
| `VAPID_SUBJECT`     | `mailto:` or `https://` contact sent to push services. Any VAPID var unset disables push      |

System page and metrics settings (all optional; the System page shows
"not configured" for anything left unset):

| Variable | Purpose |
| --- | --- |
| `METRICS_PORT` | Internal port for `GET /metrics` (Prometheus). Kept off the API port so nginx never exposes it |
| `PROMETHEUS_URL` | Where the System page reads host, container and traffic data |
| `CHATBOT_READY_URL` | The assistant's `/readyz`, probed as a dependency |
| `COMPOSE_PROJECT`, `MONITOR_SERVICES`, `MONITOR_OPTIONAL_SERVICES` | Which containers the System page expects |
| `HOST_DISK_MOUNTPOINTS` | Disks to report, default `/` |
| `BACKUP_STATUS_DIR`, `BACKUP_MAX_AGE_HOURS` | Status files written by the backup job, and when a backup counts as stale |
| `GIT_SHA`, `BUILD_TIME`, `IMAGE_TAG` | Build information, set by the Docker build |

Mail delivery uses a pluggable `MailTransport`. Development logs the message to
the console; production refuses to start with the logging transport, so a real
provider must be supplied.

Notification fan-out reaches users three ways: the `/notifications` socket while
a tab is open, Web Push through the Cloudflare Worker when the PWA is closed, and
email for a small allowlist of action-required types
(`src/notifications/notification-email.policy.ts`). All three are fire-and-forget
— a delivery failure never fails the action that triggered it.

## API documentation

Swagger UI is served with the app:

- UI: `http://localhost:3000/docs`
- OpenAPI JSON: `http://localhost:3000/docs-json`

The spec is generated from the controllers and DTOs, so it cannot drift from the
code. Protected routes show a padlock and accept a token from `POST /auth/login`
through the **Authorize** button.

## Real-time

Two Socket.IO namespaces share one authentication service. Both validate the JWT,
re-read the user row, and re-check the account every 5 minutes so a deleted or
unverified account cannot hold a connection open.

| Namespace        | Purpose                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `/notifications` | Emits `notification:new` to the owning user                       |
| `/workspace`     | Chat rooms; emits `workspace:message:new` and `workspace:revoked` |

Send the token in the handshake (`auth.token`) or as a `Bearer` header. A
long-lived socket can call `auth:refresh` with a new token instead of
reconnecting. Both namespaces use the same `CORS_ORIGIN` allow-list as the HTTP
API.

## Points

Every account starts with 3 points. Downloading a resource costs 1 point the
first time; uploading earns 2. The uploader and admins download free, and the
balance only changes through ledger rows, so `User.points` always equals the sum
of that user's `PointTransaction` amounts.

## Uploads and duplicate detection

Uploads pass through three checks before anything is stored:

1. **SHA-256** of the raw bytes for exact duplicates.
2. **Canonical text hash** for the same document saved in a different format.
3. **TF-IDF cosine similarity** (threshold 0.8) against extracted text.

Accepted files are PDF, DOCX, PPTX, CSV and TXT, up to 20 MB. Files are never
served from a public URL: downloads stream through an authenticated endpoint that
enforces the point cost. Storage keys are server-generated and never returned.

## Health and metrics

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /` | anyone | banner, used by smoke checks |
| `GET /admin/system-health` | admin | tiered status (`operational` / `degraded` / `outage`) and probes with latency: database, Redis, storage, assistant, mail |
| `GET /admin/system-infra` | admin | host, containers, API traffic, scrape targets and alerts, read from Prometheus |
| `GET /admin/system-info` | admin | build, applied / pending / failed migrations, last backup |
| `GET /metrics` on `METRICS_PORT` | Prometheus only | `http_requests_total`, `http_request_duration_seconds`, `bullmq_jobs`, `studenthub_build_info`, Node.js defaults |

## Docker

```bash
docker build -t studenthub-backend:local \
  --build-arg GIT_SHA=$(git rev-parse HEAD) \
  --build-arg BUILD_TIME=$(date -u +%Y-%m-%dT%H:%M:%SZ) .
```

A two-stage build on `node:22-bookworm-slim`: compile and generate the Prisma
client, prune dev dependencies, keep the Prisma CLI for `migrate deploy`. In the
full stack, `studenthub-infrastructure` runs `backend-migrate`
(`prisma migrate deploy`) as a one-shot job before the API starts.

Install new packages from Linux (WSL or a `node:22` container), not Windows npm:
on Windows npm can drop Linux-only optional dependencies from
`package-lock.json`, which makes `npm ci` fail inside the image.

## Tests and quality

```bash
npm run test          # unit tests
npm run test:seed     # seeder unit tests (PRNG, person factory)
npm run test:e2e      # end-to-end
npm run test:cov      # coverage
npm run lint          # eslint --fix
npm run format        # prettier
```

## Seeding a local database

```bash
npm run db:seed         # populate a local database
npm run db:seed -- --dry    # print the plan without writing
npm run db:seed:clear   # remove the seeded rows again
```

Every seeded account is already email-verified and shares the password
`Password123!`:

| Role       | Login                               |
| ---------- | ----------------------------------- |
| superadmin | `admin001@uitm.edu.my` (`Admin001`) |
| students   | `<name><n>@student.uitm.edu.my`     |

The script prints five sample logins when it finishes. What it creates:

| Entity      | Count | Notes                                                               |
| ----------- | ----- | ------------------------------------------------------------------- |
| Users       | 51    | 1 superadmin (`studentId` `0000000001`) + 50 students               |
| Resources   | 200   | real PDF/TXT/CSV files written under `UPLOAD_DIR`                   |
| Discussions | 100   | with comments, votes and consistent `score`/`commentCount`          |
| Workspaces  | 15    | members, activity log and chat messages                             |
| Mentoring   | 20    | programs with requests, sessions, events, goals, reviews and badges |
| Per user    | —     | planner tasks, notifications, ledger, bookmarks, downloads          |

Rules the seeder keeps so the data behaves like API-created data:

- `User.points` is always derived from the point ledger, never written by hand.
- Tags are normalized (`#web-dev` interests, `web-dev` content tags).
- Planner deadlines are Asia/Kuala_Lumpur midnight and stay out of the reminder
  sweep window, so seeding does not fire notifications seconds later.
- Proposed mentoring sessions are in the future, and no mentee has two active
  programs, matching the rules in `MentoringRequestService`.
- Every resource checksum matches the bytes on disk, so downloads and duplicate
  detection work.

Data is generated from a deterministic PRNG. Set `SEED_RANDOM_SEED` to change
the cohort, or `SEED_PASSWORD_HASH` to reuse a pre-computed bcrypt hash. The
seeder never deletes rows: it aborts on a unique-constraint collision, so use
`npm run db:seed:clear` (development only) before re-seeding.

## Database

The schema lives in `prisma/schema.prisma` (32 models), with 11 migrations in
`prisma/migrations`. Two constraints the schema cannot express still need raw
SQL: a partial unique index limiting each mentor/mentee pair to one open
request, and GIN indexes for the tag arrays. Neither is in a migration yet.

```bash
npm run prisma:migrate     # create and apply a migration (development)
npm run prisma:generate    # regenerate the client after schema edits
npx prisma migrate deploy  # apply pending migrations (servers, CI)
```

Migrations are append-only, and destructive changes (drop, rename, type change,
`SET NOT NULL`) ship one release after the code stops using the old shape, so
the previous version always runs on the new schema.

## Commit convention

Commit messages start with a keyword that names the kind of change:

```
add: <new module or feature>
edit: <change to existing behaviour>
fix: <bug fix>
debug: <diagnostics or troubleshooting>
```

