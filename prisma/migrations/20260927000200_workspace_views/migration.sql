CREATE TABLE "WorkspaceView" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "filters" JSONB NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkspaceView_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WorkspaceView_userId_position_idx" ON "WorkspaceView"("userId", "position");

ALTER TABLE "WorkspaceView"
ADD CONSTRAINT "WorkspaceView_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
