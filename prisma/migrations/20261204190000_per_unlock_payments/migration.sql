-- Replace the credits model with a flat per-lead unlock fee (see lib/catalog.ts UNLOCK_PRICE_PENCE).

-- 1. New Unlock table
CREATE TYPE "UnlockStatus" AS ENUM ('pending', 'paid', 'refunded', 'failed');

CREATE TABLE "Unlock" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "tradeId" TEXT NOT NULL,
    "amountPence" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'gbp',
    "status" "UnlockStatus" NOT NULL DEFAULT 'pending',
    "provider" TEXT NOT NULL DEFAULT 'stripe',
    "checkoutId" TEXT,
    "paymentRef" TEXT,
    "refundRef" TEXT,
    "refundReason" TEXT,
    "refundError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    CONSTRAINT "Unlock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Unlock_checkoutId_key" ON "Unlock"("checkoutId");
CREATE INDEX "Unlock_jobId_status_idx" ON "Unlock"("jobId", "status");
CREATE INDEX "Unlock_tradeId_status_idx" ON "Unlock"("tradeId", "status");
CREATE UNIQUE INDEX "Unlock_jobId_tradeId_key" ON "Unlock"("jobId", "tradeId");
ALTER TABLE "Unlock" ADD CONSTRAINT "Unlock_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Unlock" ADD CONSTRAINT "Unlock_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Backfill: grandfather every existing quote as a legacy £0 unlock so its conversation keeps working.
INSERT INTO "Unlock" ("id", "jobId", "tradeId", "amountPence", "status", "provider", "paymentRef", "createdAt", "paidAt", "refundedAt", "refundReason")
SELECT 'legacy_' || q."id", q."jobId", q."tradeId", 0,
       (CASE WHEN q."creditsRefunded" THEN 'refunded' ELSE 'paid' END)::"UnlockStatus",
       'legacy', 'credits:' || q."creditsCharged",
       COALESCE(q."shortlistedAt", q."createdAt"), COALESCE(q."shortlistedAt", q."createdAt"),
       CASE WHEN q."creditsRefunded" THEN CURRENT_TIMESTAMP END,
       CASE WHEN q."creditsRefunded" THEN 'refunded as credits before migration' END
FROM "Quote" q
WHERE q."status" <> 'withdrawn'
ON CONFLICT ("jobId", "tradeId") DO NOTHING;

-- 3. Shortlisting no longer exists: shortlisted quotes become plain submitted quotes.
UPDATE "Quote" SET "status" = 'submitted' WHERE "status" = 'shortlisted';

BEGIN;
CREATE TYPE "QuoteStatus_new" AS ENUM ('submitted', 'hired', 'declined', 'withdrawn');
ALTER TABLE "public"."Quote" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Quote" ALTER COLUMN "status" TYPE "QuoteStatus_new" USING ("status"::text::"QuoteStatus_new");
ALTER TYPE "QuoteStatus" RENAME TO "QuoteStatus_old";
ALTER TYPE "QuoteStatus_new" RENAME TO "QuoteStatus";
DROP TYPE "public"."QuoteStatus_old";
ALTER TABLE "Quote" ALTER COLUMN "status" SET DEFAULT 'submitted';
COMMIT;

-- 4. Drop the credits columns
ALTER TABLE "Quote" DROP COLUMN "creditsCharged", DROP COLUMN "creditsRefunded", DROP COLUMN "shortlistedAt";
ALTER TABLE "TradeProfile" DROP COLUMN "credits";
