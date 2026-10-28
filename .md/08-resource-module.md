# Academic Resource Module

## Purpose

Provide a centralized repository for academic materials.

## Resource Types

- Lecture notes
- Tutorials
- Past-year papers
- Assignments
- References
- Other faculty-approved academic materials

## Resource Data Types

- PDF
- DOCX
- PPTX
- CSV

## Upload Flow

```text
Client
 -> authenticated upload request
 -> validate metadata
 -> validate file
 -> check SHA256 for duplicates
 -> check Canonical Hash for similar documents with minor changes
 -> check TF-IDF + Cosine for similarity score
 -> upload file to object storage
 -> save metadata in PostgreSQL
 -> return resource
```

The database should store metadata and a reference/URL, not the binary file itself.

## Metadata

- title
- description
- courseCode
- category
- tags (ordered, 0-5 canonical slugs, see `03-system-design.md`)
- fileName
- fileType
- fileSize
- uploaderId
- fileKey (internal storage reference, never returned by the API)

`tags` arrives as a JSON array on the JSON APIs and may also be sent as a
comma-separated form field on the multipart upload; both are normalized to the
same canonical slug list. Order is preserved because the first tag carries the
most weight in the future personalization ranking.

## Download

Files are never served from a public URL. Access goes through an authenticated
endpoint so that the point cost can be enforced:

```text
GET /resources/:id/download
 -> require JWT
 -> resolve resource and its storage key
 -> verify the object exists in storage (404 if missing, before any charge)
 -> uploader or ADMIN: stream without charge
 -> everyone else: charge 1 point on the first download only, then stream
```

The response streams the bytes with `Content-Disposition: attachment` and the
recorded MIME type. `fileUrl` is persisted for legacy data but is no longer
returned by any endpoint, and the upload folder is not served statically.

## Points

A document is worth **1 point** to download. Uploading a document earns **+2
points**, and every account starts with **3** points. The mechanic exists to
counter knowledge hoarding: users cannot keep downloading without contributing.

Rules:

- The price is the constant `DOWNLOAD_COST = 1` in `src/points/points.constants.ts`.
  There is no per-resource price and clients cannot set one.
- The charge is **once per user per resource**, recorded in `ResourceDownload`
  with `UNIQUE(userId, resourceId)`. Re-downloads are free.
- The uploader of a resource, and any `ADMIN`, download without being charged.
- Only `STUDENT` uploads earn points; admin uploads do not.
- Rewards are credited in the same transaction as the resource row.
- A reward is idempotent per `(userId, checksumSha256)`. Deleting a resource and
  re-uploading identical bytes by the same user earns nothing again.
- Deletion does **not** claw back earned points, and buyers are **not** refunded.
  Once a resource is deleted, its entitlement rows cascade away with it.
- Balance lives in `User.points` and every change appends a `PointTransaction`
  row (`type`, `amount`, `balanceAfter`) in the same transaction, so
  `User.points` must always equal the sum of that user's ledger amounts.
- Insufficient balance returns **402 Payment Required** with
  `{ message, required, balance }`. The charge transaction rolls back, leaving
  no entitlement row.
- The balance is exposed only as `points` on `GET /users/me`.

## Resource List and Detail Access Flags

`GET /resources` and `GET /resources/:id` are public and use an optional JWT
guard. Each item includes:

- `downloadCost` - always `1`
- `viewerHasAccess` - `true` when the viewer is ADMIN, is the uploader, or has
  already bought the resource; `false` for anonymous requests

The client should render "Download (1 pt)" when `viewerHasAccess` is `false`
and route a 402 response to the upload flow.

## Resource Discovery

Support:

- keyword search
- course filtering
- category filtering
- file type filtering
- tags filtering
- sorting
- pagination

Supported `sort` values: `relevance` (default), `recent`, `popular`.

`sort=relevance` scores a bounded 300-row candidate window with the shared
tag-affinity scorer (see `03-system-design.md`) using resource tags and
`2 * bookmarks + downloads` as the quality signal. Items keep their existing
fields; the page adds `meta.personalized` and `meta.candidateWindow`, and **on
this sort only `meta.total` is the scored window size, not the table count.**
`viewerHasAccess`
and `downloadCost` are still resolved after ranking, for the requested page
only, so access cost stays at `limit` rows. Anonymous callers and callers with
no affinity get `recent` with the exact count; `recent` and `popular` are
unchanged.

## Ownership

Uploader can edit/delete their own resources.

Admin/moderator can remove inappropriate resources if moderation is implemented.

## Bookmarking

Students can bookmark resources.

Enforce:

```text
UNIQUE(resourceId, userId)
```

## Security

- Require authentication to upload.
- Validate MIME type and extension.
- Check for similarity and duplicates through three-level checking pipeline
- Enforce file-size limits.
- Never trust the original filename.
- Generate safe storage object names.
- Authorize deletion.
- Avoid exposing private storage credentials.

## Concerns

- Object storage used is Cloudflare R2.
- Implement both local object storage and Cloudflare R2.
- Make it modular and interchangable.
