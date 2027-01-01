import type {
  DFSSurvivorUserEntry,
  DFSSurvivorUserWeek,
  Player,
} from '@prisma/client';
import { prisma } from '~/db.server';

export type { DFSSurvivorUserWeek } from '@prisma/client';

/** One user's week with every entry it holds, player included. */
export type DfsSurvivorWeekWithEntries = DFSSurvivorUserWeek & {
  entries: (DFSSurvivorUserEntry & { player: Player })[];
};

export async function getDfsSurvivorWeeksByYear(year: number) {
  return prisma.dFSSurvivorUserWeek.findMany({
    where: {
      year,
    },
    orderBy: {
      week: 'asc',
    },
  });
}

export async function getDfsSurvivorWeekByYearAndWeek(
  year: number,
  week: number,
) {
  return prisma.dFSSurvivorUserWeek.findFirst({
    where: {
      year,
      week,
    },
  });
}

/** Every user's week row for one NFL week, with the entries to score. */
export async function getDfsSurvivorWeeksWithEntries(
  year: number,
  week: number,
): Promise<DfsSurvivorWeekWithEntries[]> {
  return prisma.dFSSurvivorUserWeek.findMany({
    where: { year, week },
    include: {
      entries: {
        include: {
          player: true,
        },
      },
    },
  });
}

/** Marks every user's row for one NFL week scored, or unscored. */
export async function updateDfsSurvivorWeekScored(
  year: number,
  week: number,
  isScored: boolean,
) {
  return prisma.dFSSurvivorUserWeek.updateMany({
    where: { year, week },
    data: { isScored },
  });
}

export async function createDfsSurvivorWeek(
  userId: string,
  year: number,
  week: number,
) {
  return prisma.dFSSurvivorUserWeek.create({
    data: {
      userId,
      year,
      week,
      isScored: false,
    },
  });
}

/**
 * Unscored DFS Survivor picks for a year, with the week their saved game is in
 * and the picked player's team, so a pick saved against a game Sleeper later
 * dropped or moved can be pointed at the player's real game.
 */
export async function getUnscoredDfsSurvivorEntries(year: number) {
  return prisma.dFSSurvivorUserEntry.findMany({
    // Scoring marks the user's week, not each entry, so that is what to check.
    where: { year, userWeek: { isScored: false } },
    include: {
      nflGame: { select: { year: true, week: true } },
      player: { select: { currentNFLTeamId: true } },
    },
  });
}

export async function updateDfsSurvivorEntryGame(
  id: string,
  nflGameId: string,
) {
  return prisma.dFSSurvivorUserEntry.update({
    where: { id },
    data: { nflGameId },
  });
}

export async function deleteDfsSurvivorEntries(ids: string[]) {
  if (ids.length === 0) return { count: 0 };

  return prisma.dFSSurvivorUserEntry.deleteMany({
    where: { id: { in: ids } },
  });
}

/** One member's week, with the picks saved in it. */
export async function getDfsSurvivorWeekForUser(
  userId: string,
  year: number,
  week: number,
) {
  return prisma.dFSSurvivorUserWeek.findUnique({
    where: { userId_year_week: { userId, year, week } },
    include: { entries: true },
  });
}

/** One member's whole season, each pick with its player and their team. */
export async function getDfsSurvivorWeeksForUser(userId: string, year: number) {
  return prisma.dFSSurvivorUserWeek.findMany({
    where: { userId, year },
    include: {
      entries: {
        include: { player: { include: { currentNFLTeam: true } } },
      },
    },
  });
}

/** The weeks of a season that have been scored, newest first. */
export async function getScoredDfsSurvivorWeekNumbers(year: number) {
  const weeks = await prisma.dFSSurvivorUserWeek.findMany({
    where: { year, isScored: true },
    distinct: ['week'],
    orderBy: { week: 'desc' },
    select: { week: true },
  });
  return weeks.map(({ week }) => week);
}

/** Every user's scored weeks for a season, with the points of each pick. */
export async function getScoredDfsSurvivorWeeks(year: number) {
  return prisma.dFSSurvivorUserWeek.findMany({
    where: { year, isScored: true },
    select: { userId: true, week: true, entries: { select: { points: true } } },
  });
}
