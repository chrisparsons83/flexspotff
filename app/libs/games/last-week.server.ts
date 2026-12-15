import { prisma } from '~/db.server';
import { getLocksWeeksByYear } from '~/models/locksweek.server';
import { getPoolWeeksByYear } from '~/models/poolweek.server';
import { locksWeekPoints } from '~/models/profile/sideGameScoring';
import { getQBSelectionsByWeek } from '~/models/qbselection.server';
import { getQBStreamingWeeks } from '~/models/qbstreamingweek.server';
import { assignCompetitionRanks } from '~/utils/rank';

/** The weekly games, the ones with a week to look back on. */
export type WeeklyGame = 'qbStreaming' | 'spreadPool' | 'locks' | 'dfsSurvivor';

/** One member's result in a game's week, as the game scores it. */
export type WeekResult = {
  userId: string;
  rank: number;
  /** What the standings sort on. */
  score: number;
  /** As a member reads it: "30.24", "+40", "4 (5-1-0)". */
  label: string;
  /** For a label with brackets of its own, how it reads inside others: "4, 5-1-0". */
  inBrackets?: string;
};

/** A game's newest scored week, everyone in it best first. */
export type LastWeek = { week: number; results: WeekResult[] };

const signed = (net: number) => (net > 0 ? `+${net}` : `${net}`);

const ranked = (week: number, rows: Omit<WeekResult, 'rank'>[]): LastWeek => ({
  week,
  results: assignCompetitionRanks(
    [...rows].sort((a, b) => b.score - a.score),
    row => row.score,
  ),
});

/*
 * Each game's loader reads its newest scored week, or, given a week, that one
 * as its own standings page shows it, scored or not.
 */

/** Each member's two quarterbacks in the week. */
async function qbStreaming(year: number, weekNumber?: number) {
  const week = (await getQBStreamingWeeks(year)).find(qbWeek =>
    weekNumber === undefined ? qbWeek.isScored : qbWeek.week === weekNumber,
  );
  if (!week) return null;
  const selections = await getQBSelectionsByWeek(week.id);
  return ranked(
    week.week,
    selections.map(selection => {
      const score =
        selection.standardPlayer.pointsScored +
        selection.deepPlayer.pointsScored;
      return { userId: selection.userId, score, label: score.toFixed(2) };
    }),
  );
}

/** What each member won or lost in the week, missed too. */
async function spreadPool(year: number, weekNumber?: number) {
  const week = (await getPoolWeeksByYear(year)).find(poolWeek =>
    weekNumber === undefined
      ? poolWeek.isWeekScored
      : poolWeek.weekNumber === weekNumber,
  );
  if (!week) return null;
  const [bets, missed] = await Promise.all([
    prisma.poolGamePick.groupBy({
      by: ['userId'],
      where: {
        amountBet: { gt: 0 },
        poolGame: { poolWeekId: week.id },
        ...(weekNumber === undefined ? {} : { isScored: true }),
      },
      _sum: { resultWonLoss: true },
    }),
    prisma.poolWeekMissed.groupBy({
      by: ['userId'],
      where: { poolWeekId: week.id },
      _sum: { resultWonLoss: true },
    }),
  ]);
  const nets = new Map<string, number>();
  for (const row of [...bets, ...missed]) {
    nets.set(
      row.userId,
      (nets.get(row.userId) ?? 0) + (row._sum.resultWonLoss ?? 0),
    );
  }
  const bettors = new Set(bets.map(row => row.userId));
  return ranked(
    week.weekNumber,
    [...nets].map(([userId, net]) => ({
      userId,
      score: net,
      label: `${signed(net)}${bettors.has(userId) ? '' : ', missed'}`,
    })),
  );
}

/** Each member's points and record in the week. */
async function locks(year: number, weekNumber?: number) {
  const week = (await getLocksWeeksByYear(year)).find(locksWeek =>
    weekNumber === undefined
      ? locksWeek.isWeekScored
      : locksWeek.weekNumber === weekNumber,
  );
  if (!week) return null;
  // Only the picks that count: a pick switched to the other side, or to no
  // pick, stays in the table as inactive until the week is cleaned up.
  const rows = await prisma.locksGamePick.groupBy({
    by: ['userId'],
    where: {
      isActive: { gt: 0 },
      isScored: true,
      locksGame: { locksWeekId: week.id },
    },
    _sum: { isWin: true, isLoss: true, isTie: true },
  });
  return ranked(
    week.weekNumber,
    rows.map(({ userId, _sum: sum }) => {
      const score = locksWeekPoints(sum);
      const record = `${sum.isWin ?? 0}-${sum.isLoss ?? 0}-${sum.isTie ?? 0}`;
      return {
        userId,
        score,
        label: `${score} (${record})`,
        inBrackets: `${score}, ${record}`,
      };
    }),
  );
}

/** Each member's lineup in the DFS Survivor week. */
async function dfsSurvivor(year: number, weekNumber?: number) {
  const week =
    weekNumber ??
    (
      await prisma.dFSSurvivorUserWeek.findFirst({
        where: { year, isScored: true },
        orderBy: { week: 'desc' },
        select: { week: true },
      })
    )?.week;
  if (week === undefined) return null;
  const weeks = await prisma.dFSSurvivorUserWeek.findMany({
    where: {
      year,
      week,
      // Every member has a row for every week from the day they join, so the
      // weekly standings leave out the ones with nobody in the lineup.
      ...(weekNumber === undefined
        ? { isScored: true }
        : { entries: { some: {} } }),
    },
    select: { userId: true, entries: { select: { points: true } } },
  });
  return ranked(
    week,
    weeks.map(userWeek => {
      const score = userWeek.entries.reduce(
        (sum, entry) => sum + entry.points,
        0,
      );
      return { userId: userWeek.userId, score, label: score.toFixed(2) };
    }),
  );
}

const LOADERS: Record<
  WeeklyGame,
  (year: number, week?: number) => Promise<LastWeek | null>
> = { qbStreaming, spreadPool, locks, dfsSurvivor };

/**
 * Everyone in one week of a weekly game, ranked the way its weekly standings
 * rank it. Nobody for a week the game does not have.
 */
export async function getWeekResults(
  game: WeeklyGame,
  year: number,
  week: number,
): Promise<WeekResult[]> {
  return (await LOADERS[game](year, week))?.results ?? [];
}

/**
 * Every weekly game's newest scored week this season, everyone in it ranked
 * the way the game's weekly standings rank it. Null for a game with no
 * scored week yet.
 */
export async function getLastWeeks(
  year: number,
): Promise<Record<WeeklyGame, LastWeek | null>> {
  const games = Object.keys(LOADERS) as WeeklyGame[];
  const weeks = await Promise.all(games.map(game => LOADERS[game](year)));
  return Object.fromEntries(games.map((game, i) => [game, weeks[i]])) as Record<
    WeeklyGame,
    LastWeek | null
  >;
}
