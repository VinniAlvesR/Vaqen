ALTER TABLE "Client" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Project" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Task" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Subtask" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkspaceView" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "userId" ORDER BY "createdAt", "id") * 1000)::integer AS value
  FROM "Client"
) UPDATE "Client" SET "position" = ranked.value FROM ranked WHERE "Client"."id" = ranked."id";

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "userId", "clientId" ORDER BY "createdAt", "id") * 1000)::integer AS value
  FROM "Project"
) UPDATE "Project" SET "position" = ranked.value FROM ranked WHERE "Project"."id" = ranked."id";

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "userId", "projectId" ORDER BY "createdAt", "id") * 1000)::integer AS value
  FROM "Task"
) UPDATE "Task" SET "position" = ranked.value FROM ranked WHERE "Task"."id" = ranked."id";

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "taskId" ORDER BY "createdAt", "id") * 1000)::integer AS value
  FROM "Subtask"
) UPDATE "Subtask" SET "position" = ranked.value FROM ranked WHERE "Subtask"."id" = ranked."id";

CREATE INDEX "Client_userId_position_idx" ON "Client"("userId", "position");
CREATE INDEX "Project_userId_clientId_position_idx" ON "Project"("userId", "clientId", "position");
CREATE INDEX "Task_userId_projectId_position_idx" ON "Task"("userId", "projectId", "position");
