-- Additive only: existing rows keep their data and get NULL in the new columns.
-- To revert: drop the index and the five columns below.
ALTER TABLE "Pharmacy" ADD COLUMN IF NOT EXISTS "country" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN IF NOT EXISTS "currency" TEXT;
ALTER TABLE "BuyRequest" ADD COLUMN IF NOT EXISTS "currency" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "currency" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Pharmacy_country_idx" ON "Pharmacy"("country");
