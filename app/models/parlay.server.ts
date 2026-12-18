import type { Parlay, ParlayResult, ParlayWeek, User } from '@prisma/client';
import { prisma } from '~/db.server';

export type { Parlay } from '@prisma/client';

type ParlaySave = {
  userId: User['id'];
  parlayWeekId: ParlayWeek['id'];
  slot: number;
  lineIds: string[];
  decimalOdds: number;
  locksAt: Date;
};

export const withLegs = {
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
