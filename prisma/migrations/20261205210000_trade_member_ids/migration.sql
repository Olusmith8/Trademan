-- Every trade gets a permanent Member ID ("TMC-100001", "TMC-100002", ...), shown on their profile and in admin.
-- Existing trades are numbered in sign-up order; new ones get the next number from a sequence.
CREATE SEQUENCE "trade_member_seq" START WITH 100001;

ALTER TABLE "TradeProfile" ADD COLUMN "memberId" TEXT;

WITH ordered AS (
  SELECT tp."userId", row_number() OVER (ORDER BY u."createdAt", tp."userId") AS n
  FROM "TradeProfile" tp JOIN "User" u ON u."id" = tp."userId"
)
UPDATE "TradeProfile" t SET "memberId" = 'TMC-' || (100000 + o.n)::text FROM ordered o WHERE o."userId" = t."userId";

SELECT setval('trade_member_seq', 100000 + (SELECT count(*) FROM "TradeProfile") + 1, false);

ALTER TABLE "TradeProfile"
  ALTER COLUMN "memberId" SET DEFAULT ('TMC-'::text || (nextval('trade_member_seq'::regclass))::text),
  ALTER COLUMN "memberId" SET NOT NULL;
ALTER SEQUENCE "trade_member_seq" OWNED BY "TradeProfile"."memberId";

CREATE UNIQUE INDEX "TradeProfile_memberId_key" ON "TradeProfile"("memberId");
