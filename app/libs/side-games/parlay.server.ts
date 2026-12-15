import type { SideGameScorer } from './types';
import type { ParlayLegResult } from '@prisma/client';
import { isMarketKey } from '~/libs/parlay/markets';
import { gradeParlay } from '~/libs/parlay/odds';
import { settleGameLine, settleProp } from '~/libs/parlay/settle';
import { getWeeklyStats } from '~/libs/sleeper/api.server';
import { syncNflGameWeek } from '~/libs/syncs.server';
import { getWeekNflGames } from '~/models/nflgame.server';
import { getParlaysByWeek, updateParlayGrades } from '~/models/parlay.server';
import {
  getPickedParlayLines,
  updateParlayLineResults,
} from '~/models/parlayline.server';
import {
  getParlayWeekByYearAndWeek,
  updateParlayWeek,
} from '~/models/parlayweek.server';
import { areAllNflGamesComplete } from '~/utils/helpers';
import { SUPER_BOWL_WEEK } from '~/utils/nfl-weeks';

type ScoreParlayWeekResult = {
  scored: boolean;
  message: string;
  /** How the week went, for the automation's alert. */
  detail?: string;
};

type PickedLine = Awaited<ReturnType<typeof getPickedParlayLines>>[number];
type SleeperStats = Awaited<ReturnType<typeof getWeeklyStats>>;

/**
 * Scores one Parlay Challenge week, shared by the admin Score Week button and
 * the weekly automation so the two cannot drift apart.
 *
 * The stored slate is synced first, and scoring refuses until every game of
 * the week is complete. Each picked line is then settled: game lines from the
 * final score, props from the players' Sleeper stats. A line an admin has
 * already settled keeps that result. Each parlay is graded from its legs.
 *
 * Playoff weeks (19 to 22) score the same way, from Sleeper's postseason
 * games and stats.
 *
 * A prop whose player matched nobody cannot be settled from stats. A parlay
 * waiting on one stays pending and the week is not marked scored, so a later
 * run, or an admin who settles the line by hand, finishes it. Grading is
 * idempotent, so running it again is safe.
 */
export async function scoreParlayWeek(
  year: number,
  weekNumber: number,
  {
    removeStaleGames = false,
    byAdmin = false,
  }: { removeStaleGames?: boolean; byAdmin?: boolean } = {},
): Promise<ScoreParlayWeekResult> {
  const parlayWeek = await getParlayWeekByYearAndWeek(year, weekNumber);
  if (!parlayWeek) {
    return { scored: false, message: `There's no parlay week here` };
  }

  if (weekNumber > SUPER_BOWL_WEEK) {
    return {
      scored: false,
      message: 'There are no NFL games after the Super Bowl',
    };
  }

  await syncNflGameWeek(year, [weekNumber], { removeStaleGames });

  // An empty slate would read as complete, with every prop void.
  if ((await getWeekNflGames(year, weekNumber)).length === 0) {
    return {
      scored: false,
      message: 'No NFL games are stored for this week, scoring cannot proceed',
    };
  }

  const allGamesCompleted = await areAllNflGamesComplete(year, weekNumber);
  if (!allGamesCompleted) {
    // An admin pressing Score on an incomplete week takes it over even though
    // scoring cannot proceed, so the automation cannot score it later.
    if (byAdmin) {
      await updateParlayWeek({ ...parlayWeek, autoManaged: false });
    }
    return {
      scored: false,
      message: 'Not all games have been completed, scoring cannot proceed',
    };
  }

  const lines = await getPickedParlayLines(parlayWeek.id);
  const needsStats = lines.some(
    line => line.result === 'PENDING' && line.playerName !== null,
  );
  const stats: SleeperStats = needsStats
    ? await getWeeklyStats(year, weekNumber)
    : {};

  const settled = lines.map(line => ({
    id: line.id,
    before: line.result,
    result: line.result === 'PENDING' ? settleLine(line, stats) : line.result,
  }));
  const changed = settled.filter(line => line.result !== line.before);
  if (changed.length > 0) await updateParlayLineResults(changed);

  const results = new Map(settled.map(line => [line.id, line.result]));
  const parlays = await getParlaysByWeek(parlayWeek.id);
  const grades = parlays.map(parlay => ({
    id: parlay.id,
    ...gradeParlay(
      parlay.legs.map(leg => ({
        priceAmerican: leg.line.priceAmerican,
        gameId: leg.line.nflGameId,
        market: leg.line.market,
        selection: leg.line.selection,
        playerName: leg.line.playerName,
        playerTeam: leg.line.playerTeam,
        result: results.get(leg.lineId) ?? leg.line.result,
      })),
    ),
  }));
  if (grades.length > 0) await updateParlayGrades(grades);

  const waiting = grades.filter(grade => grade.result === 'PENDING').length;
  if (waiting > 0) {
    if (byAdmin) {
      await updateParlayWeek({ ...parlayWeek, autoManaged: false });
    }
    const handLines = new Set(
      parlays
        .filter(
          parlay => grades.find(g => g.id === parlay.id)?.result === 'PENDING',
        )
        .flatMap(parlay => parlay.legs)
        .filter(leg => results.get(leg.lineId) === 'PENDING')
        .map(leg => leg.lineId),
    ).size;
    return {
      scored: false,
      message: `${waiting} ${
        waiting === 1 ? 'parlay is' : 'parlays are'
      } waiting on ${handLines} ${
        handLines === 1 ? 'line' : 'lines'
      } to be settled by hand`,
    };
  }

  await updateParlayWeek({
    ...parlayWeek,
    isWeekScored: true,
    autoManaged: byAdmin ? false : parlayWeek.autoManaged,
  });

  const hits = grades.filter(grade => grade.result === 'WON').length;
  const detail = `${hits} of ${grades.length} ${
    grades.length === 1 ? 'parlay' : 'parlays'
  } hit`;
  return { scored: true, message: `Week has been scored: ${detail}`, detail };
}

function settleLine(line: PickedLine, stats: SleeperStats): ParlayLegResult {
  if (!isMarketKey(line.market)) return 'PENDING';
  const bet = {
    market: line.market,
    selection: line.selection,
    point: line.point,
  };

  if (line.playerName === null) {
    return settleGameLine(bet, {
      homeTeam: line.nflGame.homeTeam.name,
      awayTeam: line.nflGame.awayTeam.name,
      homeScore: line.nflGame.homeTeamScore,
      awayScore: line.nflGame.awayTeamScore,
    });
  }

  // A player nobody could match is not proof they sat out; leave it to an
  // admin rather than voiding a leg that may have won.
  if (!line.player) return 'PENDING';
  return settleProp(bet, stats[line.player.sleeperId]);
}

/**
 * The Parlay Challenge half of the scoring phase. Only an open week the
 * automation owns, that is not scored yet, is a candidate: a week that never
 * opened had nothing entered. The completeness guard lives in the shared score
 * function so the admin button and this path agree.
 */
export const parlayChallengeScorer: SideGameScorer = {
  game: 'Parlay Challenge',
  async scoreWeek(year: number, week: number) {
    const parlayWeek = await getParlayWeekByYearAndWeek(year, week);
    if (
      !parlayWeek ||
      !parlayWeek.isOpen ||
      parlayWeek.isWeekScored ||
      !parlayWeek.autoManaged
    ) {
      return { status: 'skipped' };
    }

    const { scored, detail } = await scoreParlayWeek(year, week);
    return scored ? { status: 'scored', detail } : { status: 'skipped' };
  },
};
