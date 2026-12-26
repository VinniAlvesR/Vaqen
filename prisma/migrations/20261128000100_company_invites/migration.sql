BEGIN;
ALTER TABLE "OrganizationInvite" ADD COLUMN "targetUserId" TEXT REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "OrganizationInvite_targetUserId_expiresAt_idx" ON "OrganizationInvite"("targetUserId", "expiresAt");
CREATE TABLE "OrganizationInviteLink" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "remainingUses" INTEGER NOT NULL CHECK ("remainingUses" >= 0)
);
CREATE INDEX "OrganizationInviteLink_organizationId_expiresAt_idx" ON "OrganizationInviteLink"("organizationId", "expiresAt");
COMMIT;
