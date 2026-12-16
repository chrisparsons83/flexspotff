import type { ParlayLegResult, ParlayLine, ParlayWeek } from '@prisma/client';
import { prisma } from '~/db.server';

export type { ParlayLine } from '@prisma/client';

const withGame = {
  nflGame: { include: { homeTeam: true, awayTeam: true } },
} as const;

/** The week's board: every line still on offer, with its game. */
export async function getOfferedParlayLines(parlayWeekId: ParlayWeek['id']) {
  return prisma.parlayLine.findMany({
    where: { parlayWeekId, isWithdrawn: false },
    include: withGame,
    orderBy: [{ nflGame: { gameStartTime: 'asc' } }, { group: 'asc' }],
  });
}

/** Just enough of the stored board to tell what a retry still needs. */
export async function getParlayLineCoverage(parlayWeekId: ParlayWeek['id']) {
  return prisma.parlayLine.findMany({
    where: { parlayWeekId, isWithdrawn: false },
    select: { nflGameId: true, market: true },
    distinct: ['nflGameId', 'market'],
  });
}

/**
 * Every line someone has a leg on, withdrawn or not, since a withdrawn line
 * is still a bet that was placed. Lines nobody picked need no grading.
 */
export async function getPickedParlayLines(parlayWeekId: ParlayWeek['id']) {
  return prisma.parlayLine.findMany({
    where: { parlayWeekId, legs: { some: {} } },
    include: { ...withGame, player: { select: { sleeperId: true } } },
  });
}

export async function getParlayLinesByIds(ids: ParlayLine['id'][]) {
  return prisma.parlayLine.findMany({
    where: { id: { in: ids } },
    include: withGame,
  });
}

export async function updateParlayLineResults(
  results: { id: ParlayLine['id']; result: ParlayLegResult }[],
  gradedAt = new Date(),
) {
  return prisma.$transaction(
    results.map(({ id, result }) =>
      prisma.parlayLine.update({
        where: { id },
        data: { result, gradedAt: result === 'PENDING' ? null : gradedAt },
      }),
    ),
  );
}

/** The games among those given that have parlay lines on them. */
export async function getNflGamesWithParlayLines(gameIds: string[]) {
  if (gameIds.length === 0) return [];
  const rows = await prisma.parlayLine.findMany({
    where: { nflGameId: { in: gameIds } },
    select: {
      nflGameId: true,
      nflGame: { select: { week: true, homeTeamId: true, awayTeamId: true } },
    },
    distinct: ['nflGameId'],
  });
  return rows.map(row => ({ id: row.nflGameId, ...row.nflGame }));
}

/** Points every line on one game at another, as when Sleeper reissues it. */
export async function moveParlayLinesToGame(
  fromGameId: string,
  toGameId: string,
) {
  return prisma.parlayLine.updateMany({
    where: { nflGameId: fromGameId },
    data: { nflGameId: toGameId },
  });
}
