-- AlterTable
ALTER TABLE "PlannerTask" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- DropIndex: fully covered by the (userId, dueDate) prefix below.
DROP INDEX "PlannerTask_userId_idx";

-- DropIndex: every read is scoped to one user, so a global dueDate index serves nothing.
DROP INDEX "PlannerTask_dueDate_idx";

-- CreateIndex
CREATE INDEX "PlannerTask_userId_dueDate_idx" ON "PlannerTask"("userId", "dueDate");

-- CreateIndex
CREATE INDEX "PlannerTask_status_remindedAt_idx" ON "PlannerTask"("status", "remindedAt");
