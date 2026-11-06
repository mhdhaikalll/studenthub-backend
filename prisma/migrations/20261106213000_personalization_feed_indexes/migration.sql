-- Personalization windows read visible rows newest-first, so each feed needs an
-- index that covers its filter and its sort instead of a full sort per request.
CREATE INDEX "Discussion_isHidden_createdAt_idx" ON "Discussion"("isHidden", "createdAt");

CREATE INDEX "Resource_isHidden_createdAt_idx" ON "Resource"("isHidden", "createdAt");

CREATE INDEX "Workspace_createdAt_idx" ON "Workspace"("createdAt");

CREATE INDEX "MentoringProfile_createdAt_idx" ON "MentoringProfile"("createdAt");
