import type { Parlay, ParlayResult, ParlayWeek, User } from '@prisma/client';
import { prisma } from '~/db.server';
import { correlatedDecimalOdds } from '~/libs/parlay/correlation';

export type { Parlay } from '@prisma/client';

type ParlaySave = {
  userId: User['id'];
  parlayWeekId: ParlayWeek['id'];
  slot: number;
  lineIds: string[];
  decimalOdds: number;
  locksAt: Date;
};

const withLegs = {
  legs: {
    include: {
      line: {
        include: { nflGame: { include: { homeTeam: true, awayTeam: true } } },
      },
    },
  },
} as const;

export async function getParlaysByUserAndWeek(
  userId: User['id'],
  parlayWeekId: ParlayWeek['id'],
) {
  return prisma.parlay.findMany({
    where: { userId, parlayWeekId },
    include: withLegs,
    orderBy: { slot: 'asc' },
  });
}

export async function getParlaysByWeek(parlayWeekId: ParlayWeek['id']) {
  return prisma.parlay.findMany({
    where: { parlayWeekId },
    include: {
      ...withLegs,
      user: { select: { id: true, discordName: true } },
    },
    orderBy: [{ userId: 'asc' }, { slot: 'asc' }],
  });
}

/**
 * Replaces one slot's parlay with the legs given, in one transaction, so a
 * failed save cannot leave a parlay with half its legs.
 */
export async function saveParlay({
  userId,
  parlayWeekId,
  slot,
  lineIds,
  decimalOdds,
  locksAt,
}: ParlaySave) {
  const [, parlay] = await prisma.$transaction([
    prisma.parlay.deleteMany({ where: { userId, parlayWeekId, slot } }),
    prisma.parlay.create({
      data: {
        userId,
        parlayWeekId,
        slot,
        decimalOdds,
        locksAt,
        legs: { create: lineIds.map(lineId => ({ lineId })) },
      },
    }),
  ]);
  return parlay;
}

export async function deleteParlay(
  userId: User['id'],
  parlayWeekId: ParlayWeek['id'],
  slot: number,
) {
  return prisma.parlay.deleteMany({ where: { userId, parlayWeekId, slot } });
}

export async function updateParlayGrades(
  grades: { id: Parlay['id']; result: ParlayResult; decimalOdds: number }[],
  gradedAt = new Date(),
) {
  return prisma.$transaction(
    grades.map(({ id, result, decimalOdds }) =>
      prisma.parlay.update({
        where: { id },
        data: {
          result,
          decimalOdds,
          gradedAt: result === 'PENDING' ? null : gradedAt,
        },
      }),
    ),
  );
}

/**
 * Re-prices the unscored parlays with a leg on the lines given, after those
 * lines moved. A parlay's odds follow its legs until it is scored.
 */
export async function repriceParlaysOnLines(lineIds: string[]) {
  if (lineIds.length === 0) return 0;
  const parlays = await prisma.parlay.findMany({
    where: { result: 'PENDING', legs: { some: { lineId: { in: lineIds } } } },
    include: { legs: { include: { line: true } } },
  });
  await prisma.$transaction(
    parlays.map(parlay =>
      prisma.parlay.update({
        where: { id: parlay.id },
        data: {
          decimalOdds: correlatedDecimalOdds(
            parlay.legs.map(({ line }) => ({
              priceAmerican: line.priceAmerican,
              gameId: line.nflGameId,
              market: line.market,
              selection: line.selection,
              playerName: line.playerName,
              playerTeam: line.playerTeam,
            })),
          ),
        },
      }),
    ),
  );
  return parlays.length;
}

/** Every parlay of the season that hit, for the leaderboards. */
export async function getHitParlaysByYear(year: ParlayWeek['year']) {
  return prisma.parlay.findMany({
    where: { result: 'WON', parlayWeek: { year } },
    select: {
      id: true,
      userId: true,
      decimalOdds: true,
      parlayWeek: { select: { weekNumber: true } },
      _count: { select: { legs: true } },
      user: { select: { id: true, discordName: true, discordUsername: true } },
    },
  });
}

/** The seasons the game has been played in, newest first. */
export async function getParlayYears() {
  const rows = await prisma.parlayWeek.findMany({
    distinct: ['year'],
    select: { year: true },
  });
  return rows.map(row => row.year).sort((a, b) => b - a);
}
