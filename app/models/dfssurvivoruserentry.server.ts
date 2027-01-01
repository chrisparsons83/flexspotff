import type { DFSSurvivorUserEntry } from '@prisma/client';
import { prisma } from '~/db.server';
import type {
  DfsSurvivorPick,
  DfsSurvivorSlot,
} from '~/libs/dfs-survivor/slots';

export type { DFSSurvivorUserEntry } from '@prisma/client';

export async function updateDfsSurvivorEntryPoints(
  id: DFSSurvivorUserEntry['id'],
  points: DFSSurvivorUserEntry['points'],
) {
  return prisma.dFSSurvivorUserEntry.update({
    where: { id },
    data: { points },
  });
}

/** These members' picks for one week, with each player's name and position. */
export async function getDfsSurvivorEntriesByUsers(
  userIds: string[],
  year: number,
  week: number,
) {
  return prisma.dFSSurvivorUserEntry.findMany({
    where: { year, week, userId: { in: userIds } },
    include: { player: { select: { fullName: true, position: true } } },
  });
}

/** A member's picks of these players in any other week of the season. */
export async function getDfsSurvivorEntriesInOtherWeeks({
  userId,
  year,
  week,
  playerIds,
}: {
  userId: string;
  year: number;
  week: number;
  playerIds: string[];
}) {
  return prisma.dFSSurvivorUserEntry.findMany({
    where: {
      userId,
      year,
      playerId: { in: playerIds },
      week: { not: week },
    },
    include: { player: true },
  });
}

/**
 * Writes one member's changes to a week in a single transaction: picks moved
 * out of other weeks are deleted, then slots are cleared and filled.
 */
export async function updateDfsSurvivorLineup({
  userId,
  year,
  week,
  deleteEntryIds,
  clearSlots,
  picks,
}: {
  userId: string;
  year: number;
  week: number;
  deleteEntryIds: string[];
  clearSlots: DfsSurvivorSlot[];
  picks: DfsSurvivorPick[];
}) {
  return prisma.$transaction([
    ...deleteEntryIds.map(id =>
      prisma.dFSSurvivorUserEntry.delete({ where: { id } }),
    ),
    ...clearSlots.map(slot =>
      prisma.dFSSurvivorUserEntry.deleteMany({
        where: { userId, year, week, position: slot },
      }),
    ),
    ...picks.map(pick =>
      prisma.dFSSurvivorUserEntry.upsert({
        where: {
          userId_year_week_position: {
            userId,
            year,
            week,
            position: pick.slot,
          },
        },
        update: {
          playerId: pick.playerId,
          nflGameId: pick.gameId,
          points: 0,
        },
        create: {
          userId,
          year,
          week,
          position: pick.slot,
          playerId: pick.playerId,
          nflGameId: pick.gameId,
          points: 0,
        },
      }),
    ),
  ]);
}
