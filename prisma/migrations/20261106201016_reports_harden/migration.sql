-- AlterTable
ALTER TABLE "Resource" ADD COLUMN     "isHidden" BOOLEAN NOT NULL DEFAULT false;

-- Preserve existing misconduct reports before the legacy table is dropped.
INSERT INTO "Report" (
    "id", "reporterId", "targetType", "targetId", "targetUserId",
    "reason", "details", "status", "reviewedById", "reviewedAt",
    "adminNote", "createdAt", "updatedAt"
)
SELECT
    "id",
    "reporterId",
    'MENTORING',
    COALESCE("workspaceId", "targetUserId"),
    "targetUserId",
    "reason"::text::"ReportReason",
    "details",
    "status"::text::"ReportStatus",
    "reviewedById",
    "reviewedAt",
    "adminNote",
    "createdAt",
    "updatedAt"
FROM "MentoringReport";

-- DropForeignKey
ALTER TABLE "MentoringReport" DROP CONSTRAINT "MentoringReport_reporterId_fkey";

-- DropForeignKey
ALTER TABLE "MentoringReport" DROP CONSTRAINT "MentoringReport_reviewedById_fkey";

-- DropForeignKey
ALTER TABLE "MentoringReport" DROP CONSTRAINT "MentoringReport_targetUserId_fkey";

-- DropTable
DROP TABLE "MentoringReport";

-- DropEnum
DROP TYPE "MentoringReportReason";

-- DropEnum
DROP TYPE "MentoringReportStatus";
