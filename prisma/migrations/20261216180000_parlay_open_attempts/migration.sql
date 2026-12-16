-- AlterTable
ALTER TABLE "ParlayWeek" ADD COLUMN "openAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "bracketAlertedAt" TIMESTAMP(3);
