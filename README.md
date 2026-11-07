# StudentHub API

Backend for a student community platform: academic resource sharing, Q&A
discussions, peer mentoring and collaboration workspaces, with a points economy
that stops knowledge hoarding.

Built with NestJS 11, Prisma 6 and PostgreSQL.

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
| `admin`           | System health, user roles, content moderation                       |
| `reports`         | One report flow for discussions, resources, workspaces, mentoring   |

## Requirements

- Node.js 22+
- PostgreSQL 14+
- npm

## Setup

```bash
npm install
cp .env.example .env      # then fill in the values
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

| Variable          | Purpose                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `DATABASE_URL`    | PostgreSQL connection string                                                                  |
| `JWT_SECRET`      | Token signing key; must be 16+ chars and is rejected in production if left at the placeholder |
| `JWT_EXPIRES_IN`  | Access token lifetime, default `7d`                                                           |
| `CORS_ORIGIN`     | Comma-separated allow-list shared by HTTP and both Socket.IO namespaces                       |
| `APP_URL`         | Base URL used to build verification and reset links                                           |
| `UPLOAD_DIR`      | Local storage root; never served statically                                                   |
| `STORAGE_DRIVER`  | `local` (default) or `r2`                                                                     |
| `R2_*`            | Endpoint, bucket and credentials, required when `STORAGE_DRIVER=r2`                           |
| `SWAGGER_ENABLED` | Serve the OpenAPI docs; on outside production by default                                      |

Mail delivery uses a pluggable `MailTransport`. Development logs the message to
the console; production refuses to start with the logging transport, so a real
provider must be supplied.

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

## Tests and quality

```bash
npm run test          # unit tests
npm run test:e2e      # end-to-end
npm run test:cov      # coverage
npm run lint          # eslint --fix
npm run format        # prettier
```

## Database

The schema lives in `prisma/schema.prisma` (31 models) and the initial migration
is in `prisma/migrations`. Two constraints the schema cannot express still need
raw SQL: a partial unique index limiting each mentor/mentee pair to one open
request, and GIN indexes for the tag arrays. Neither is in the migration yet.

```bash
npm run prisma:migrate     # create and apply a migration
npm run prisma:generate    # regenerate the client after schema edits
```

## Commit convention

Commit messages start with a keyword that names the kind of change:

```
add: <new module or feature>
edit: <change to existing behaviour>
fix: <bug fix>
debug: <diagnostics or troubleshooting>
```

## Planned

The planner module (`11-planner-module.md`) is intentionally out of scope.
