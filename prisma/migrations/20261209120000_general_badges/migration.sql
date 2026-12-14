-- Generalise "MentoringBadge" into "Badge" so badges can come from any module.
-- Change record: docs/changes/2026-12-09-general-badges.md
--
-- Hand-written on purpose. `prisma migrate diff` produces DROP TABLE +
-- CREATE TABLE for a model rename, which would delete every badge already
-- earned. This renames in place instead, so all existing rows, ids and
-- awardedAt timestamps survive, and ends in exactly the state Prisma expects
-- (constraint and index names included).

-- 1. New enum: which part of the app a badge belongs to.
CREATE TYPE "BadgeCategory" AS ENUM ('MENTORING', 'DISCUSSIONS', 'RESOURCES');

-- 2. New notification type for non-mentoring badges.
--    (PostgreSQL 12+ allows ADD VALUE inside the migration transaction as long
--    as the value is not used in the same transaction; it is not.)
ALTER TYPE "NotificationType" ADD VALUE 'BADGE';

-- 3. Rename the table, its primary key, foreign key and indexes.
ALTER TABLE "MentoringBadge" RENAME TO "Badge";
ALTER TABLE "Badge" RENAME CONSTRAINT "MentoringBadge_pkey" TO "Badge_pkey";
ALTER TABLE "Badge" RENAME CONSTRAINT "MentoringBadge_userId_fkey" TO "Badge_userId_fkey";
ALTER INDEX "MentoringBadge_userId_idx" RENAME TO "Badge_userId_idx";
ALTER INDEX "MentoringBadge_userId_code_key" RENAME TO "Badge_userId_code_key";

-- 4. category: every existing row is a mentoring badge. The default only
--    backfills those rows; it is dropped so new rows must state a category.
ALTER TABLE "Badge" ADD COLUMN "category" "BadgeCategory" NOT NULL DEFAULT 'MENTORING';
ALTER TABLE "Badge" ALTER COLUMN "category" DROP DEFAULT;

-- 5. audience: only mentoring badges have one (MENTOR / MENTEE).
ALTER TABLE "Badge" ALTER COLUMN "audience" DROP NOT NULL;

-- 6. revokedAt: set when a content badge no longer qualifies; NULL = held.
ALTER TABLE "Badge" ADD COLUMN "revokedAt" TIMESTAMP(3);
