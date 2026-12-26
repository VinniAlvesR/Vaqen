ALTER TABLE "user" ADD COLUMN "companyName" TEXT;
ALTER TABLE "UserPreference"
  ADD COLUMN "landingPage" TEXT NOT NULL DEFAULT 'today',
  ADD COLUMN "weekStart" TEXT NOT NULL DEFAULT 'sunday';
