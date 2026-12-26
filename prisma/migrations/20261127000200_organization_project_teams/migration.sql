BEGIN;

CREATE TYPE "OrganizationProjectVisibility" AS ENUM ('INTERNAL', 'RESTRICTED');
CREATE TYPE "OrganizationProjectRole" AS ENUM ('LEAD', 'PARTICIPANT');

ALTER TABLE "OrganizationRecord"
    ADD COLUMN "projectId" TEXT,
    ADD COLUMN "phaseId" TEXT,
    ADD COLUMN "visibility" "OrganizationProjectVisibility" NOT NULL DEFAULT 'RESTRICTED',
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrganizationEvent" ADD COLUMN "authorId" TEXT;

-- Existing projects remain visible to organization members. Their original creator
-- cannot be established reliably from the legacy author-name snapshot.
UPDATE "OrganizationRecord" SET "visibility" = 'INTERNAL' WHERE "type" = 'PROJECT';

UPDATE "OrganizationRecord" AS task
SET "projectId" = project."id"
FROM "OrganizationRecord" AS project
WHERE task."type" = 'TASK'
  AND project."type" = 'PROJECT'
  AND project."organizationId" = task."organizationId"
  AND project."id" = task."parentId";

UPDATE "OrganizationRecord" AS child
SET "projectId" = task."projectId"
FROM "OrganizationRecord" AS task
WHERE child."type" IN ('SUBTASK', 'CHECKLIST')
  AND task."type" = 'TASK'
  AND task."organizationId" = child."organizationId"
  AND task."id" = child."parentId";

ALTER TABLE "OrganizationRecord" ADD CONSTRAINT "OrganizationRecord_project_scope_check"
CHECK (
    ("type" IN ('CLIENT', 'PROJECT') AND "projectId" IS NULL)
    OR ("type" IN ('TASK', 'SUBTASK', 'CHECKLIST') AND "projectId" IS NOT NULL AND "parentId" IS NOT NULL)
);

ALTER TABLE "OrganizationRecord" ADD CONSTRAINT "OrganizationRecord_phase_type_check"
CHECK ("phaseId" IS NULL OR "type" = 'TASK');

CREATE TABLE "OrganizationProjectMember" (
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "OrganizationProjectRole" NOT NULL DEFAULT 'PARTICIPANT',
    CONSTRAINT "OrganizationProjectMember_pkey" PRIMARY KEY ("organizationId", "projectId", "userId")
);

CREATE TABLE "OrganizationProjectPhase" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3),
    CONSTRAINT "OrganizationProjectPhase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrganizationProjectMilestone" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "phaseId" TEXT,
    "name" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "OrganizationProjectMilestone_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrganizationTaskCollaborator" (
    "organizationId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    CONSTRAINT "OrganizationTaskCollaborator_pkey" PRIMARY KEY ("organizationId", "taskId", "userId")
);

INSERT INTO "OrganizationProjectMember" ("organizationId", "projectId", "userId")
SELECT DISTINCT task."organizationId", task."projectId", task."assigneeId"
FROM "OrganizationRecord" AS task
JOIN "OrganizationMember" AS member
  ON member."organizationId" = task."organizationId"
 AND member."userId" = task."assigneeId"
WHERE task."type" = 'TASK' AND task."projectId" IS NOT NULL;

CREATE INDEX "OrganizationRecord_organizationId_parentId_id_idx" ON "OrganizationRecord"("organizationId", "parentId", "id");
CREATE INDEX "OrganizationRecord_organizationId_type_id_idx" ON "OrganizationRecord"("organizationId", "type", "id");
CREATE INDEX "OrganizationRecord_organizationId_projectId_type_id_idx" ON "OrganizationRecord"("organizationId", "projectId", "type", "id");
CREATE INDEX "OrganizationRecord_organizationId_projectId_type_phaseId_idx" ON "OrganizationRecord"("organizationId", "projectId", "type", "phaseId");
CREATE INDEX "OrganizationRecord_organizationId_projectId_type_assigneeId_idx" ON "OrganizationRecord"("organizationId", "projectId", "type", "assigneeId");
CREATE INDEX "OrganizationRecord_organizationId_projectId_type_completedA_idx" ON "OrganizationRecord"("organizationId", "projectId", "type", "completedAt", "dueDate");

CREATE UNIQUE INDEX "OrganizationProjectMember_one_lead" ON "OrganizationProjectMember"("organizationId", "projectId") WHERE "role" = 'LEAD';
CREATE INDEX "OrganizationProjectMember_organizationId_userId_projectId_idx" ON "OrganizationProjectMember"("organizationId", "userId", "projectId");
CREATE UNIQUE INDEX "OrganizationProjectPhase_organizationId_projectId_id_key" ON "OrganizationProjectPhase"("organizationId", "projectId", "id");
CREATE INDEX "OrganizationProjectPhase_organizationId_projectId_position__idx" ON "OrganizationProjectPhase"("organizationId", "projectId", "position", "id");
CREATE UNIQUE INDEX "OrganizationProjectMilestone_organizationId_projectId_id_key" ON "OrganizationProjectMilestone"("organizationId", "projectId", "id");
CREATE INDEX "OrganizationProjectMilestone_organizationId_projectId_dueDa_idx" ON "OrganizationProjectMilestone"("organizationId", "projectId", "dueDate", "id");
CREATE INDEX "OrganizationProjectMilestone_organizationId_projectId_phase_idx" ON "OrganizationProjectMilestone"("organizationId", "projectId", "phaseId");
CREATE INDEX "OrganizationTaskCollaborator_organizationId_userId_taskId_idx" ON "OrganizationTaskCollaborator"("organizationId", "userId", "taskId");
CREATE INDEX "OrganizationEvent_organizationId_recordId_createdAt_id_idx" ON "OrganizationEvent"("organizationId", "recordId", "createdAt", "id");
CREATE INDEX "OrganizationEvent_authorId_idx" ON "OrganizationEvent"("authorId");

ALTER TABLE "OrganizationRecord" ADD CONSTRAINT "OrganizationRecord_organizationId_projectId_fkey"
FOREIGN KEY ("organizationId", "projectId") REFERENCES "OrganizationRecord"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationRecord" ADD CONSTRAINT "OrganizationRecord_organizationId_projectId_phaseId_fkey"
FOREIGN KEY ("organizationId", "projectId", "phaseId") REFERENCES "OrganizationProjectPhase"("organizationId", "projectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "OrganizationProjectMember" ADD CONSTRAINT "OrganizationProjectMember_organizationId_projectId_fkey"
FOREIGN KEY ("organizationId", "projectId") REFERENCES "OrganizationRecord"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationProjectMember" ADD CONSTRAINT "OrganizationProjectMember_organizationId_userId_fkey"
FOREIGN KEY ("organizationId", "userId") REFERENCES "OrganizationMember"("organizationId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationProjectPhase" ADD CONSTRAINT "OrganizationProjectPhase_organizationId_projectId_fkey"
FOREIGN KEY ("organizationId", "projectId") REFERENCES "OrganizationRecord"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationProjectMilestone" ADD CONSTRAINT "OrganizationProjectMilestone_organizationId_projectId_fkey"
FOREIGN KEY ("organizationId", "projectId") REFERENCES "OrganizationRecord"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationProjectMilestone" ADD CONSTRAINT "OrganizationProjectMilestone_organizationId_projectId_phas_fkey"
FOREIGN KEY ("organizationId", "projectId", "phaseId") REFERENCES "OrganizationProjectPhase"("organizationId", "projectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "OrganizationTaskCollaborator" ADD CONSTRAINT "OrganizationTaskCollaborator_organizationId_taskId_fkey"
FOREIGN KEY ("organizationId", "taskId") REFERENCES "OrganizationRecord"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationTaskCollaborator" ADD CONSTRAINT "OrganizationTaskCollaborator_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationEvent" ADD CONSTRAINT "OrganizationEvent_authorId_fkey"
FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
