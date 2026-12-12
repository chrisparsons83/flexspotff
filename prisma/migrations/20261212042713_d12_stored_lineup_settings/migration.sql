-- AlterTable
ALTER TABLE "D12League" ADD COLUMN     "bestBall" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rosterOwners" JSONB,
ADD COLUMN     "rosterPositions" TEXT[],
ADD COLUMN     "settingsRefreshedAt" TIMESTAMP(3);

