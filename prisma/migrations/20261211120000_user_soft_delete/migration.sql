-- Soft-deleted users keep their row (and the content hanging off it) but are anonymised.
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
