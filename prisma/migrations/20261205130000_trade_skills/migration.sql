-- Specialist skills per trade, and skill-first matching for jobs.
ALTER TABLE "TradeProfile" ADD COLUMN "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "TradeProfile_skills_idx" ON "TradeProfile" USING GIN ("skills");

ALTER TABLE "Job" ADD COLUMN "skill" TEXT;
ALTER TABLE "Job" ADD COLUMN "skillOnlyUntil" TIMESTAMP(3);
ALTER TABLE "Job" ADD COLUMN "widenNotifiedAt" TIMESTAMP(3);
