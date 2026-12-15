-- CreateEnum
CREATE TYPE "ParlayLegResult" AS ENUM ('PENDING', 'WON', 'LOST', 'PUSH', 'VOID');

-- CreateEnum
CREATE TYPE "ParlayResult" AS ENUM ('PENDING', 'WON', 'LOST', 'VOID');

-- CreateTable
CREATE TABLE "NflWeekGameOdds" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "week" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "events" JSONB NOT NULL,

    CONSTRAINT "NflWeekGameOdds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParlayWeek" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "year" INTEGER NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "isWeekScored" BOOLEAN NOT NULL DEFAULT false,
    "autoManaged" BOOLEAN NOT NULL DEFAULT true,
    "openAlertedAt" TIMESTAMP(3),
    "linesFetchedAt" TIMESTAMP(3),

    CONSTRAINT "ParlayWeek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParlayLine" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "parlayWeekId" TEXT NOT NULL,
    "nflGameId" TEXT NOT NULL,
    "oddsApiEventId" TEXT NOT NULL,
    "bookmaker" TEXT NOT NULL,
    "market" TEXT NOT NULL,
    "selection" TEXT NOT NULL,
    "playerName" TEXT,
    "playerId" TEXT,
    "playerTeam" TEXT,
    "point" DOUBLE PRECISION,
    "priceAmerican" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "groupLabel" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "result" "ParlayLegResult" NOT NULL DEFAULT E'PENDING',
    "gradedAt" TIMESTAMP(3),

    CONSTRAINT "ParlayLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Parlay" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "parlayWeekId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "decimalOdds" DOUBLE PRECISION NOT NULL,
    "locksAt" TIMESTAMP(3) NOT NULL,
    "result" "ParlayResult" NOT NULL DEFAULT E'PENDING',
    "gradedAt" TIMESTAMP(3),

    CONSTRAINT "Parlay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParlayLeg" (
    "id" TEXT NOT NULL,
    "parlayId" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,

    CONSTRAINT "ParlayLeg_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NflWeekGameOdds_year_week_key" ON "NflWeekGameOdds"("year", "week");

-- CreateIndex
CREATE UNIQUE INDEX "ParlayWeek_year_weekNumber_key" ON "ParlayWeek"("year", "weekNumber");

-- CreateIndex
CREATE INDEX "ParlayLine_parlayWeekId_isWithdrawn_idx" ON "ParlayLine"("parlayWeekId", "isWithdrawn");

-- CreateIndex
CREATE INDEX "ParlayLine_nflGameId_idx" ON "ParlayLine"("nflGameId");

-- CreateIndex
CREATE INDEX "Parlay_parlayWeekId_result_idx" ON "Parlay"("parlayWeekId", "result");

-- CreateIndex
CREATE UNIQUE INDEX "Parlay_userId_parlayWeekId_slot_key" ON "Parlay"("userId", "parlayWeekId", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "ParlayLeg_parlayId_lineId_key" ON "ParlayLeg"("parlayId", "lineId");

-- AddForeignKey
ALTER TABLE "ParlayLine" ADD CONSTRAINT "ParlayLine_parlayWeekId_fkey" FOREIGN KEY ("parlayWeekId") REFERENCES "ParlayWeek"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParlayLine" ADD CONSTRAINT "ParlayLine_nflGameId_fkey" FOREIGN KEY ("nflGameId") REFERENCES "NFLGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParlayLine" ADD CONSTRAINT "ParlayLine_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parlay" ADD CONSTRAINT "Parlay_parlayWeekId_fkey" FOREIGN KEY ("parlayWeekId") REFERENCES "ParlayWeek"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parlay" ADD CONSTRAINT "Parlay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParlayLeg" ADD CONSTRAINT "ParlayLeg_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "ParlayLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParlayLeg" ADD CONSTRAINT "ParlayLeg_parlayId_fkey" FOREIGN KEY ("parlayId") REFERENCES "Parlay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

