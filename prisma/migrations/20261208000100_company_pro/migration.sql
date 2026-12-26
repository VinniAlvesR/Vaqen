BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "user" ADD COLUMN "activeCompanyId" TEXT;
CREATE UNIQUE INDEX "user_activeCompanyId_key" ON "user"("activeCompanyId");
CREATE INDEX "Organization_ownerId_idx" ON "Organization"("ownerId");

ALTER TABLE "user" ADD CONSTRAINT "user_activeCompanyId_fkey"
  FOREIGN KEY ("activeCompanyId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep the single existing company selected even when its owner is not currently Pro.
UPDATE "user" AS account
SET "activeCompanyId" = only_company.id
FROM (
  SELECT "ownerId", MIN(id) AS id
  FROM "Organization"
  GROUP BY "ownerId"
  HAVING COUNT(*) = 1
) AS only_company
WHERE account.id = only_company."ownerId";

COMMIT;
