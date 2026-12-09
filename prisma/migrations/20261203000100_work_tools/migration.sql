CREATE TABLE "WorkImportReceipt" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "key" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "createdCount" INTEGER NOT NULL,
  PRIMARY KEY ("userId", "key")
);

CREATE TABLE "CompanyWorkTemplate" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "content" JSONB NOT NULL
);
CREATE INDEX "CompanyWorkTemplate_organizationId_idx" ON "CompanyWorkTemplate"("organizationId");
