# Personalization Module

## Purpose

Rank content by how well it matches what a student has told the system they care
about, and by what the student has actually done.

The module is a **cross-cutting scorer, not a feed of its own**. It owns no
routes, no tables and no client-facing endpoints. Instead it produces one
`tag -> weight` affinity map per authenticated user, and the discussion,
resource, workspace and mentoring modules use that map to order their existing
lists. This is what makes personalization work "across all modules": the same
interest tags, the same activity signals and the same scoring constants decide
the order of every discovery surface, so a user who registers and picks
interests immediately sees relevant discussions, resources, workspaces and
mentors at the top of their lists.

The model is deterministic, local and score-based. There is no AI/ML
dependency, no embedding store, no offline training and no external service,
consistent with `03-system-design.md`.

## Core Features

- Explicit-interest signal from `User.interest`
- Implicit-activity signal derived from rows that already exist
- Deterministic `tag -> weight` affinity map
- Positional tag weighting
- Engagement/quality prior
- Bounded candidate-window ranking
- Falls back to the module's previous order for anonymous and cold-start callers
- No schema change, no migration, no new table

## Non-Goals

- No view/impression/click tracking. Signals are only rows that already exist.
- No `UserInteraction` table and no fire-and-forget writes from other modules.
- No learned weights, no matrix factorization, no embeddings.
- No change to the mentoring transaction lifecycle, points or notifications.
- No caching layer in this iteration. The affinity map is rebuilt per request.
- No new recommendation endpoint. Recommendations are the relevance-ordered
  lists that already exist.

## Architecture

```text
src/personalization/
  personalization.module.ts        # provides + exports PersonalizationService
  personalization.service.ts       # affinity aggregation + page orchestration
  personalization.util.ts          # pure scoring functions
  personalization.constants.ts     # every tunable weight
  personalization.types.ts         # AffinityMap, ScorableItem, PersonalizedPage
  personalization.util.spec.ts
  personalization.service.spec.ts
```

`PersonalizationModule` is registered in `src/app.module.ts` and exports one
provider, `PersonalizationService`.

**Dependency direction is one-way.** The module imports nothing from
`discussion`, `resource`, `workspace` or `mentoring`. It depends only on the
global `PrismaService` and the shared tag helpers in `common/tags`. Each feature
module imports `PersonalizationModule` and injects the service:

```text
discussion ─┐
resource   ─┤
workspace  ─┼──> PersonalizationModule ──> PrismaService
mentoring  ─┘                          └─> common/tags
```

Feature modules therefore keep ownership of their own `where`, `select`,
guards and card projections, and the scorer cannot drift from their filters.
The reverse dependency would be a circular import and is forbidden.

## Data Flow

```text
GET /discussions | /resources | /workspaces | /mentors
 -> optional/required JWT
 -> module builds its normal `where` from query filters
 -> PersonalizationService.affinityFor(viewerId)
      -> one transaction, bounded reads of explicit + implicit signals
      -> buildAffinity(signals) -> Map<tag, 0..1>
 -> empty map OR anonymous?
      yes -> module's previous default order, exact `total`,
             meta.personalized = false
      no  -> fetch a bounded candidate window with the same `where`
             -> score each row
             -> sort deterministically
             -> slice the requested page
             -> resolve per-viewer state for that page only
             -> meta.personalized = true, meta.candidateWindow = window size
```

## Affinity Map

`PersonalizationService.affinityFor(userId)` runs one `$transaction` containing
nine bounded reads. Every list read is `take: 50`, newest first, and uses an
existing index (`authorId`, `uploaderId`, `userId`, `(workspaceId, userId)`, or
a unique key).

| Signal | Source | Base weight |
|---|---|---:|
| Explicit interests | `User.interest` (ordered) | `1.0` |
| Authored discussion tags | `Discussion` where `authorId`, `isHidden = false` | `0.6` |
| Authored resource tags | `Resource` where `uploaderId` | `0.6` |
| Upvoted discussion tags | `DiscussionVote.value = 1` | `0.5` |
| Downvoted discussion tags | `DiscussionVote.value = -1` | `-0.5` |
| Bookmarked resource tags | `ResourceBookmark` | `0.7` |
| Downloaded resource tags | `ResourceDownload` | `0.5` |
| Joined workspace tags | `WorkspaceMember` -> `Workspace.tags` | `0.4` |
| Own mentor expertise | `MentoringProfile.expertise` | `0.4` |

Rules:

- Each signal contributes `baseWeight * tagPositionWeight(index)` for every tag
  on the row, so the first (most central) tag counts most.
- Interests are **not** decayed. Every other signal is multiplied by a recency
  factor and by its own row timestamp (`createdAt`, `joinedAt`, or the mentor
  profile's `createdAt`).
- Downvotes are negative, so a tag that is only ever downvoted is dropped.
  Negatives cannot push a positive tag below zero, because non-positive totals
  are removed after summation.
- Remaining weights are normalized so the strongest tag is exactly `1.0`, then
  the strongest `50` tags are kept.
- Output is ordered by weight descending, then key ascending, so identical
  inputs always produce an identical map.
- `tagKey()` reduces `#web-dev` and `web-dev` to the same key, which is why
  interest format (`#slug`) and content tags (bare slug) interoperate.
- Rows that cascade away with deleted content simply stop contributing; there
  is no cleanup job.
- If the transaction fails, the service logs a warning and returns an empty
  map. A personalized feed must never turn a working list endpoint into a 500.

### Recency decay

```text
decay(ageDays) = RECENCY_FLOOR
               + (1 - RECENCY_FLOOR) * 0.5 ^ (ageDays / HALF_LIFE_DAYS)
```

With `HALF_LIFE_DAYS = 30` and `RECENCY_FLOOR = 0.25`: a new signal counts
fully, a 30-day-old signal counts `0.625`, and very old activity approaches
`0.25` instead of disappearing.

## Item Scoring

```text
tagScore = min(1, Σ over item tags: affinity[tagKey] * tagPositionWeight(index))
quality  = squash(engagementMetric)          # squash(x) = x / (x + 1)
score    = round(0.85 * tagScore + 0.15 * quality, 3)
```

`tagPositionWeight(index) = 1 / (1 + 0.25 * index)`, already used by the shared
tag vocabulary, so tag order is meaningful on both the user side and the item
side. `matchScore` is this rounded value.

Engagement metric per module, using columns the card already loads:

| Module | `engagementMetric` |
|---|---|
| Discussion | `max(0, score) + 2 * ln(1 + commentCount)` |
| Resource | `2 * bookmarks + downloads` |
| Workspace | `number of messages` |
| Mentor | not applicable — `scoreMentor` is used instead (see below) |

Tie-break order is always:

1. `score` descending
2. `createdAt` descending
3. `id` ascending

This is a total order: two identical requests always return the same sequence.

The `0.85 / 0.15` split is deliberate. Tags dominate, so a highly engaged but
irrelevant item cannot outrank a relevant one; engagement still separates items
with equal affinity and keeps the cold-start feed sensible. All weights live in
`personalization.constants.ts`:

| Constant | Value | Meaning |
|---|---:|---|
| `AFFINITY_TAG_LIMIT` | 50 | max tags kept in the affinity map |
| `AFFINITY_READ_LIMIT` | 50 | rows read per activity signal |
| `HALF_LIFE_DAYS` | 30 | activity half-life |
| `RECENCY_FLOOR` | 0.25 | minimum recency multiplier |
| `TAG_SCORE_WEIGHT` | 0.85 | affinity share of the item score |
| `QUALITY_WEIGHT` | 0.15 | engagement share of the item score |
| `RELEVANCE_CANDIDATE_WINDOW` | 300 | rows scored in memory |
| `MENTOR_CONTEXT_TAG_LIMIT` | 10 | affinity tags passed to `scoreMentor` |

## Candidate-Window Pagination

`sort=relevance` is scored in memory, so it is bounded rather than exact:

1. Run the module's existing `where` unchanged.
2. Fetch `take: 300`, ordered by the module's previous default
   (`createdAt desc`), selecting only the fields needed for scoring plus the
   card projection.
3. Score and sort in memory with the tie-break above.
4. Slice `(page - 1) * limit` to `+ limit`.
5. Return the normal page envelope plus `meta.personalized: true` and
   `meta.candidateWindow: 300`.

Consequences, all confined to `sort=relevance`:

- **`meta.total` is the scored window size, not the table count.** A client that
  needs an exact count must use a non-relevance sort.
- A page beyond the window returns an empty `data` array with correct `meta`,
  without re-querying.
- Per-viewer enrichment (viewer votes, access flags, capacity counts) runs only
  on the sliced page, never on all 300 candidates.
- Every other sort keeps exact SQL ordering and an exact `count`.

## Per-Module Integration

`sort=relevance` was added to each module's existing sort enum and is the
default. Existing sorts, fields and guards are unchanged.

### Discussions

```text
GET /discussions?sort=relevance|recent|top|discussed
```

- `relevance` is the default. Authenticated callers with a non-empty affinity
  are ranked; each item gains `matchScore`.
- The same `where` is used as every other sort, so search, category, `courseCode`,
  author and `tag` filters cannot drift.
- `viewerVote` / `viewerHasVoted` are resolved after ranking, for the page only.
- Hidden discussions are excluded from both the list and the affinity read.

### Resources

```text
GET /resources?sort=relevance|recent|popular
```

- `relevance` is the default. Ranking uses resource tags and
  `2 * bookmarks + downloads`; the window query alone counts downloads, and the
  response card drops that extra count so the shape matches other sorts.
- `viewerHasAccess` and `downloadCost` are resolved **after** ranking, for the
  requested page only, so the points/entitlement query stays at `limit` rows.
- `uploaderId`, `tag`, `category` and `fileType` filters behave exactly as on
  any other sort.

### Workspaces

```text
GET /workspaces?sort=relevance|recent|active
```

- `relevance` is the default. Ranking uses workspace tags and message count.
- The window query reuses the **exact same SQL `where`**, including
  `scope` and the visibility rule. A private workspace of another user can
  never enter the candidate set, even transiently, let alone the response.
- `scope=member` / `scope=owned` therefore keep their meaning on the
  relevance path.

### Mentoring

```text
GET /mentors?sort=relevance|recent|rating|experienced
```

- `relevance` is the default and is now genuinely implemented. It previously
  fell through to `createdAt desc`.
- Ranking reuses the existing `scoreMentor` unchanged, with context tags drawn
  from the caller's affinity map (strongest 10) plus any explicit `expertise`
  and `course` filter, over the same filtered candidate pool. `matchScore` is
  the mentor score.
- `GET /mentors/recommended` is a separate endpoint and is unchanged.
- `hasCapacity=true` keeps its own capacity-scan path, which filters after
  loading. That path is ordered by the existing order, so relevance does not
  apply when it is used.

## Cold Start and Anonymous Callers

| Caller | Result |
|---|---|
| Anonymous | module's previous default order, exact `total` |
| Authenticated, no interests and no activity | same previous default order, exact `total` |
| Authenticated, affinity map non-empty | ranked window |

The fallback is not an error. It returns HTTP 200 with
`meta.personalized: false` and `meta.candidateWindow: 0`, so a client can tell
"nothing to personalize yet" from "personalized". A user who has only received
downvotes also lands here, because non-positive totals are dropped.

## Response Contract

On the relevance path only:

```json
{
  "data": [ { "...card...", "matchScore": 0.87 } ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 300,
    "totalPages": 15,
    "personalized": true,
    "candidateWindow": 300
  }
}
```

- `matchScore` is added by the discussion and mentor lists. Resource and
  workspace cards keep their existing shape, because their score is already
  implied by order and adding a field would be an unnecessary contract change.
- `meta.personalized` and `meta.candidateWindow` are added to all four lists.
- Non-relevance sorts keep the original `PaginatedResult` shape.
- Anonymous output stays byte-identical to the pre-personalization contract.

## Failure Modes

- **Affinity read fails.** Logged; empty map; module falls back to its previous
  order. No 500.
- **Window smaller than the requested offset.** Empty page with correct meta.
- **Legacy or malformed tags in a row.** `weightedTags` dedupes and `tagKey`
  tolerates `#`/spacing/case; no extra validation path is needed.
- **Content deleted or hidden.** Signal rows cascade or are excluded, so
  affinity simply shrinks; nothing references a missing row.
- **Admin-hidden discussion.** Excluded from authored-tag reads, matching
  every existing read path.
- **Own content.** Authored items are not excluded from the caller's own feed,
  matching the pre-existing list behaviour. Changing that is a product
  decision, not a scoring detail.

## Validation

Unit tests are pure and do not touch a database:

- `personalization.util.spec.ts`
  - `decayFactor` is 1 at age 0, halfway between floor and 1 at one half-life,
    and never below the floor.
  - `buildAffinity` merges interests with activity, decays older signals,
    drops a tag whose only signal is a downvote, clamps negatives, normalizes
    the strongest tag to `1.0`, and is order-independent.
  - `scoreTags` weights the first tag above the last and caps at `1`.
  - `scoreItem` respects the `0.85 / 0.15` split and falls back to engagement
    only on a cold start.
  - `compareRanked` is a total order: score, then `createdAt`, then `id`.
- `personalization.service.spec.ts`
  - `affinityFor` issues bounded reads and returns an empty map, without
    throwing, when Prisma rejects.
  - `rank` slices page 2 of the same scored window and reports the window size.
  - `fallbackPage` marks the page not personalized and keeps the exact total.

Behavioural checks:

1. `GET /discussions` without a token is unchanged.
2. With a token whose interests match a tag, matching items come first and
   `meta.personalized === true`.
3. `?sort=top` is unchanged and keeps the exact `total`.
4. Page 2 of `?sort=relevance` returns the next slice of the same window.
5. A non-member never sees another user's private workspace on any page.
6. `GET /mentors?sort=relevance` returns a ranked order, not `createdAt`.
7. A user with no interests and no activity gets the normal feed with HTTP 200.

## Interaction With Points, Notifications, Planner

- **Points.** Download signals affect affinity, but scoring never changes a
  price, an entitlement or a ledger row.
- **Notifications.** The module emits nothing. It has no side effects.
- **Planner.** Planner tasks are per-user private data with no tags, so planner
  is explicitly **not** a personalization signal. Do not invent one.
- **Admin.** Admin list endpoints are not personalized; they are operational
  views with exact counts.

## Risks and Deferred Work

- **`total` semantics under `sort=relevance`.** It is window size, not table
  count. Mitigated by `meta.candidateWindow`, module docs, and exact counts on
  every other sort.
- **Per-request cost.** Nine bounded reads per personalized list, all indexed.
  Acceptable at FYP scale. A per-user memoized affinity map (e.g. 60s TTL) is
  the obvious next step, deliberately deferred to avoid a stale-cache surface.
- **Popularity bias.** High-engagement items win at equal affinity. The
  `0.85 / 0.15` split keeps tags dominant and the constant is isolated for
  tuning.
- **Default-sort change is observable** for authenticated clients that never
  passed `sort`. It is an explicit product choice, documented in every affected
  module doc, and reversible by changing one DTO default per module.

## Related Documents

- `03-system-design.md` — tag vocabulary and the scoring summary.
- `05-user-module.md` — `interest` is the explicit input.
- `07-discussion-module.md`, `08-resource-module.md`,
  `09-mentoring-module.md`, `10-workspace-module.md` — the consumers.
- `11-planner-module.md`, `12-notification-module.md` — intentionally not
  personalized.
