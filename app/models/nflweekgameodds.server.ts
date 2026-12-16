import type { NflWeekGameOdds } from '@prisma/client';
import { prisma } from '~/db.server';

export async function getNflWeekGameOdds(
  year: NflWeekGameOdds['year'],
  week: NflWeekGameOdds['week'],
) {
  return prisma.nflWeekGameOdds.findUnique({
    where: { year_week: { year, week } },
  });
}

/** Replaces the week's stored game lines with a new fetch. */
export async function saveNflWeekGameOdds(
  year: NflWeekGameOdds['year'],
  week: NflWeekGameOdds['week'],
  events: unknown[],
  fetchedAt: Date,
) {
  const data = { fetchedAt, events: events as object[] };
  return prisma.nflWeekGameOdds.upsert({
    where: { year_week: { year, week } },
    create: { year, week, ...data },
    update: data,
  });
}
