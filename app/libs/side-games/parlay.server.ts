import type { SideGameScoreOutcome, SideGameScorer } from './types';
import type { ParlayLegResult } from '@prisma/client';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { isMarketKey } from '~/libs/parlay/markets';
import { gradeParlay } from '~/libs/parlay/odds';
import { settleGameLine, settleProp } from '~/libs/parlay/settle';
import { getWeeklyStats } from '~/libs/sleeper/api.server';
import {
  moveParlayLinesToRealGames,
  syncNflGameWeek,
} from '~/libs/syncs.server';
import { getWeekNflGames } from '~/models/nflgame.server';
import { getParlaysByWeek, updateParlayGrades } from '~/models/parlay.server';
import {
  getPickedParlayLines,
  updateParlayLineResults,
} from '~/models/parlayline.server';
import {
  type ParlayWeek,
  getParlayWeekByYearAndWeek,
  markParlayWeekScoreAlerted,
  updateParlayWeek,
} from '~/models/parlayweek.server';
import { SUPER_BOWL_WEEK } from '~/utils/nfl-weeks';

type ScoreParlayWeekResult = {
  scored: boolean;
  message: string;
  /** How the week went, for the automation's alert. */
  detail?: string;
  /** Waiting on a line only an admin can settle. */
  needsAdmin?: boolean;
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

  const { listedGameIds } = await syncNflGameWeek(year, [weekNumber], {
    removeStaleGames,
  });

  // An empty slate would read as complete, with every prop void.
  let games = await getWeekNflGames(year, weekNumber);
  if (games.length === 0) {
    return {
      scored: false,
      message: 'No NFL games are stored for this week, scoring cannot proceed',
    };
  }

  // A game Sleeper dropped never completes, so it would hold the week open for
  // good. Its lines follow a reissued game of the same teams if there is one,
  // and otherwise void, since the game is not complete.
  const dropped = droppedGameIds(games, listedGameIds, new Date());
  if (dropped.size > 0) {
    await moveParlayLinesToRealGames(year, [...dropped]);
    games = await getWeekNflGames(year, weekNumber);
  }
  const allGamesCompleted = games.every(
    game => dropped.has(game.id) || game.status === 'complete',
  );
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
  // An empty answer would void every prop of the week.
  if (needsStats && Object.keys(stats ?? {}).length === 0) {
    return {
      scored: false,
      message:
        'Sleeper returned no stats for this week, scoring cannot proceed',
    };
  }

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
      needsAdmin: true,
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

/** How long past kickoff a game Sleeper no longer lists counts as dropped. */
const DROPPED_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * The stored games Sleeper no longer lists. An empty answer is more likely a
 * Sleeper hiccup than a week with no games, so it drops nothing; and a game
 * only counts once a day past its kickoff, so a game missing from one answer
 * does not void real bets.
 */
export function droppedGameIds(
  games: { id: string; sleeperGameId: string; gameStartTime: Date }[],
  listedGameIds: Set<string>,
  now: Date,
): Set<string> {
  if (listedGameIds.size === 0) return new Set();
  return new Set(
    games
      .filter(
        game =>
          !listedGameIds.has(game.sleeperGameId) &&
          now.getTime() - game.gameStartTime.getTime() >= DROPPED_AFTER_MS,
      )
      .map(game => game.id),
  );
}

function settleLine(line: PickedLine, stats: SleeperStats): ParlayLegResult {
  if (!isMarketKey(line.market)) return 'PENDING';
  // Moved out of the week since the bet was made, or dropped by Sleeper, so
  // it has no score here.
  if (line.nflGame.status !== 'complete') return 'VOID';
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

    const { scored, detail, message, needsAdmin } = await scoreParlayWeek(
      year,
      week,
    );
    if (scored) return { status: 'scored', detail };
    if (needsAdmin && !parlayWeek.scoreAlertedAt) {
      return alertWaitingWeek(parlayWeek, week, message);
    }
    return { status: 'skipped' };
  },
};

/**
 * Posts the one alert that a week waits on lines only an admin can settle,
 * such as a player nobody could match, so it does not sit unscored in
 * silence. The marker is set only when the alert was posted, so a Discord
 * outage or posting being off leaves it for the next run.
 */
async function alertWaitingWeek(
  parlayWeek: ParlayWeek,
  week: number,
  message: string,
): Promise<SideGameScoreOutcome> {
  try {
    const result = await postAdminAlert(
      `**Parlay Challenge** week ${week} cannot be scored yet: ${message}. Settle them on the week's admin page, then press Score Week.`,
    );
    if (result.status === 'skipped') console.warn(result.reason);
    if (result.status === 'posted')
      await markParlayWeekScoreAlerted(parlayWeek);
  } catch (error) {
    // The week is unchanged, so the next run tries the alert again.
    console.warn(
      `Admin alert failed for Parlay Challenge week ${week}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return { status: 'skipped' };
}
