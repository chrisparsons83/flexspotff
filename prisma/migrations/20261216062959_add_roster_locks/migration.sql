-- CreateTable
CREATE TABLE "RosterLock" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leagueId" TEXT NOT NULL,
    "rosterId" INTEGER NOT NULL,
    "bracket" "BracketType" NOT NULL,
    "round" INTEGER NOT NULL,
    "backInContentionAlertedAt" TIMESTAMP(3),

    CONSTRAINT "RosterLock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RosterLockAlert" (
    "year" INTEGER NOT NULL,
    "week" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RosterLockAlert_pkey" PRIMARY KEY ("year","week","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "RosterLock_leagueId_rosterId_key" ON "RosterLock"("leagueId", "rosterId");

-- AddForeignKey
ALTER TABLE "RosterLock" ADD CONSTRAINT "RosterLock_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

