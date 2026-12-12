ALTER TABLE "Organization"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedById" TEXT;
ALTER TABLE "OrganizationRecord"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedById" TEXT;
CREATE INDEX "Organization_deletedAt_idx" ON "Organization"("deletedAt");
CREATE INDEX "OrganizationRecord_organizationId_deletedAt_idx" ON "OrganizationRecord"("organizationId", "deletedAt");
CREATE INDEX "OrganizationRecord_deletedAt_idx" ON "OrganizationRecord"("deletedAt");
