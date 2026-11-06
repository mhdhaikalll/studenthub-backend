-- One open report per reporter+target; resolved reports may be filed again.
CREATE UNIQUE INDEX "Report_reporterId_targetType_targetId_pending_key"
ON "Report" ("reporterId", "targetType", "targetId")
WHERE "status" = 'PENDING';