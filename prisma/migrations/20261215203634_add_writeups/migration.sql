-- CreateEnum
CREATE TYPE "WriteupGame" AS ENUM ('QB_STREAMING', 'SPREAD_POOL', 'LOCKS', 'DFS_SURVIVOR', 'SURVIVOR');

-- CreateEnum
CREATE TYPE "WriteupState" AS ENUM ('DRAFT', 'POSTED', 'SKIPPED');

-- CreateTable
CREATE TABLE "Writeup" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "game" "WriteupGame" NOT NULL,
    "year" INTEGER NOT NULL,
    "week" INTEGER NOT NULL,
    "text" TEXT NOT NULL DEFAULT E'',
    "includeBreakdown" BOOLEAN NOT NULL DEFAULT true,
    "state" "WriteupState" NOT NULL DEFAULT E'DRAFT',
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "placeholders" JSONB,
    "channelId" TEXT,
    "messageIds" TEXT[],
    "pingedDiscordIds" TEXT[],
    "messagesGone" BOOLEAN NOT NULL DEFAULT false,
    "sendingUntil" TIMESTAMP(3),

    CONSTRAINT "Writeup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Writeup_postedById_idx" ON "Writeup"("postedById");

-- CreateIndex
CREATE UNIQUE INDEX "Writeup_game_year_week_key" ON "Writeup"("game", "year", "week");

-- AddForeignKey
ALTER TABLE "Writeup" ADD CONSTRAINT "Writeup_postedById_fkey" FOREIGN KEY ("postedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

