import {
  type FieldParlay,
  type GradedResult,
  type MemberParlay,
  buildMostBacked,
  buildParlayBetTypes,
  buildParlayCareer,
  buildParlaySeasons,
  countParlayTitlesIn,
} from './parlayProfile';
import type { ParlayLegView } from '~/components/layout/parlay/types';
import { legView } from '~/components/layout/parlay/views';
import { prisma } from '~/db.server';
import { parlayBoards, parlayWeekRuns } from '~/libs/parlay/launch';
import { parlaySeasonOver } from '~/libs/parlay/standings';
import { withLegs } from '~/models/parlay.server';

/**
 * Everything the Parlay tab shows, and the champion badge.
 *
 * Only graded parlays are read. A grade is written once every game of the
 * week is complete, so nothing here gives away a parlay that could still
 * change, and it is what the standings show. `isWeekScored` is not the test:
 * a week waiting on an admin already has its hits on the leaderboard.
 */

const GRADED = { not: 'PENDING' } as const;

/** One of the member's parlays as the Parlay Log draws it. */
export type ParlayLogEntry = {
  id: string;
  year: number;
  weekNumber: number;
  slot: number;
  legs: ParlayLegView[];
};

/**
 * The graded parlays in these seasons, legs only counted. Weeks a season does
 * not have are left out, as the standings leave them out.
 */
export async function getFieldParlays(
  years: number[],
  result: typeof GRADED | 'WON' = GRADED,
): Promise<FieldParlay[]> {
  const rows = await prisma.parlay.findMany({
    where: { result, parlayWeek: { year: { in: years } } },
    select: {
      id: true,
      userId: true,
      result: true,
      decimalOdds: true,
      parlayWeek: { select: { year: true, weekNumber: true } },
      _count: { select: { legs: true } },
    },
  });
  return rows
    .filter(row =>
      parlayWeekRuns(row.parlayWeek.year, row.parlayWeek.weekNumber),
    )
    .map(row => ({
      id: row.id,
      userId: row.userId,
      year: row.parlayWeek.year,
      weekNumber: row.parlayWeek.weekNumber,
      result: row.result as GradedResult,
      decimalOdds: row.decimalOdds,
      legs: row._count.legs,
    }));
}

/** The seasons among these that are settled; see `parlaySeasonOver`. */
async function getFinishedYears(years: number[]): Promise<Set<number>> {
  const weeks = (
    await prisma.parlayWeek.findMany({
      where: { year: { in: years } },
      select: {
        year: true,
        weekNumber: true,
        isOpen: true,
        isWeekScored: true,
      },
    })
  ).filter(week => parlayWeekRuns(week.year, week.weekNumber));
  return new Set(
    years.filter(year =>
      parlaySeasonOver(
        parlayBoards(year),
        weeks.filter(week => week.year === year),
      ),
    ),
  );
}

export async function getParlayProfile(userId: string) {
  const rows = await prisma.parlay.findMany({
    where: { userId, result: GRADED },
    include: {
      ...withLegs,
      parlayWeek: { select: { year: true, weekNumber: true } },
    },
  });
  // Only weeks the season has, as the standings count them.
  const played = rows.filter(row =>
    parlayWeekRuns(row.parlayWeek.year, row.parlayWeek.weekNumber),
  );
  if (played.length === 0) return { hasPlayed: false as const };

  const years = [...new Set(played.map(row => row.parlayWeek.year))];
  const [field, overYears] = await Promise.all([
    getFieldParlays(years),
    getFinishedYears(years),
  ]);

  const mine: MemberParlay[] = played.map(row => ({
    id: row.id,
    year: row.parlayWeek.year,
    weekNumber: row.parlayWeek.weekNumber,
    parlayWeekId: row.parlayWeekId,
    result: row.result as GradedResult,
    decimalOdds: row.decimalOdds,
    legs: row.legs.map(({ line }) => ({
      result: line.result,
      priceAmerican: line.priceAmerican,
      market: line.market,
      selection: line.selection,
      playerId: line.playerId,
      playerName: line.playerName,
    })),
  }));
  const seasons = buildParlaySeasons({ mine, field, userId, overYears });

  return {
    hasPlayed: true as const,
    career: buildParlayCareer({ mine, field, seasons }),
    seasons,
    betTypes: buildParlayBetTypes(mine),
    mostBacked: buildMostBacked(mine),
    // Newest week first, then by slot. The field's rows stay on the server.
    log: played
      .map(
        (row): ParlayLogEntry => ({
          id: row.id,
          year: row.parlayWeek.year,
          weekNumber: row.parlayWeek.weekNumber,
          slot: row.slot,
          legs: row.legs.flatMap(leg => legView(leg.line) ?? []),
        }),
      )
      .sort(
        (a, b) =>
          b.year - a.year || b.weekNumber - a.weekNumber || a.slot - b.slot,
      ),
  };
}

/**
 * Seasons won: rank 1 once the season is over. Only finished seasons where
 * the member has a hit can be won, and only hits decide the ranking.
 */
export async function countParlayTitles(userId: string): Promise<number> {
  const mine = await prisma.parlay.findMany({
    where: { userId, result: 'WON' },
    select: { parlayWeek: { select: { year: true } } },
    distinct: ['parlayWeekId'],
  });
  const years = [...new Set(mine.map(hit => hit.parlayWeek.year))];
  if (years.length === 0) return 0;

  const overYears = await getFinishedYears(years);
  if (overYears.size === 0) return 0;
  const hits = await getFieldParlays([...overYears], 'WON');
  return countParlayTitlesIn(hits, userId, overYears);
}
