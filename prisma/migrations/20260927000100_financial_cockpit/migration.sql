CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING', 'PAID', 'CANCELED');
CREATE TYPE "ExpenseCategory" AS ENUM ('SOFTWARE', 'MARKETING', 'TAX', 'CONTRACTOR', 'EQUIPMENT', 'OPERATIONS', 'OTHER');
CREATE TYPE "CollectionChannel" AS ENUM ('WHATSAPP', 'EMAIL', 'OTHER');

CREATE TABLE "FinancialSettings" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "monthlyRevenueGoalCents" INTEGER NOT NULL DEFAULT 0,
  "taxReservePercent" DECIMAL(5,2) NOT NULL DEFAULT 0, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "FinancialSettings_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ExpenseRecurrence" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "projectId" TEXT, "description" TEXT NOT NULL,
  "category" "ExpenseCategory" NOT NULL DEFAULT 'OTHER', "amountCents" INTEGER NOT NULL, "dayOfMonth" INTEGER NOT NULL,
  "startsOn" TIMESTAMP(3) NOT NULL, "endsOn" TIMESTAMP(3), "active" BOOLEAN NOT NULL DEFAULT true, "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExpenseRecurrence_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Expense" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "projectId" TEXT, "recurrenceId" TEXT, "periodKey" TEXT,
  "description" TEXT NOT NULL, "category" "ExpenseCategory" NOT NULL DEFAULT 'OTHER', "amountCents" INTEGER NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL, "paidAt" TIMESTAMP(3), "status" "ExpenseStatus" NOT NULL DEFAULT 'PENDING',
  "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CollectionContact" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "paymentId" TEXT NOT NULL, "channel" "CollectionChannel" NOT NULL,
  "message" TEXT NOT NULL, "notes" TEXT, "contactedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextActionAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CollectionContact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinancialSettings_userId_key" ON "FinancialSettings"("userId");
CREATE INDEX "ExpenseRecurrence_userId_active_startsOn_idx" ON "ExpenseRecurrence"("userId", "active", "startsOn");
CREATE INDEX "ExpenseRecurrence_userId_projectId_idx" ON "ExpenseRecurrence"("userId", "projectId");
CREATE INDEX "Expense_userId_status_dueDate_idx" ON "Expense"("userId", "status", "dueDate");
CREATE INDEX "Expense_userId_paidAt_idx" ON "Expense"("userId", "paidAt");
CREATE INDEX "Expense_userId_projectId_idx" ON "Expense"("userId", "projectId");
CREATE UNIQUE INDEX "Expense_recurrenceId_periodKey_key" ON "Expense"("recurrenceId", "periodKey");
CREATE INDEX "CollectionContact_userId_nextActionAt_idx" ON "CollectionContact"("userId", "nextActionAt");
CREATE INDEX "CollectionContact_paymentId_contactedAt_idx" ON "CollectionContact"("paymentId", "contactedAt");

ALTER TABLE "FinancialSettings" ADD CONSTRAINT "FinancialSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExpenseRecurrence" ADD CONSTRAINT "ExpenseRecurrence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExpenseRecurrence" ADD CONSTRAINT "ExpenseRecurrence_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurrenceId_fkey" FOREIGN KEY ("recurrenceId") REFERENCES "ExpenseRecurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CollectionContact" ADD CONSTRAINT "CollectionContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CollectionContact" ADD CONSTRAINT "CollectionContact_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "ProjectPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
