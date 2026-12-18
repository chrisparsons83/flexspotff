import { dfsSurvivorScorer } from './dfs-survivor.server';
import { locksChallengeOpener } from './locks-opening.server';
import { locksChallengeScorer } from './locks.server';
import {
  alertIncompleteBracket,
  parlayChallengeOpener,
} from './parlay-opening.server';
import { parlayChallengeScorer } from './parlay.server';
import { spreadPoolOpener } from './pool-opening.server';
import { poolScorer } from './pool.server';
import { qbStreamingScorer } from './qb-streaming.server';
import type {
  SideGameAction,
  SideGameOpener,
  SideGameScorer,
  SideGameSyncReport,
} from './types';
import { scoringCandidateWeeks } from './weeks';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { PLAYOFF_GAMES, parlayBoards } from '~/libs/parlay/launch';
import { syncNflGameWeek } from '~/libs/syncs.server';
import { getCurrentNflWeek, getWeekNflGames } from '~/models/nflgame.server';
import { getCurrentSeason } from '~/models/season.server';
import { LAST_AUTOMATED_WEEK } from '~/utils/helpers';
import {
  FIRST_POSTSEASON_WEEK,
  LAST_REGULAR_SEASON_WEEK,
  SUPER_BOWL_WEEK,
} from '~/utils/nfl-weeks';

/**
 * The scoring phase's per-game modules, one line per game. Each module owns its
 * own eligibility rule and writes.
 */
const SCORING_GAMES: SideGameScorer[] = [
  locksChallengeScorer,
  poolScorer,
  qbStreamingScorer,
  dfsSurvivorScorer,
  parlayChallengeScorer,
];

/**
 * The opening phase's per-game modules, one line per game. Each module owns
 * its own eligibility rule and writes.
 */
const OPENING_GAMES: SideGameOpener[] = [
  locksChallengeOpener,
  spreadPoolOpener,
  parlayChallengeOpener,
];

/**
 * Converges the weekly side games on `now`: scores what is due, then opens what
 * is due, and reports what it did so the job runner can log and fail the run.
 *
 * Both jobs are thin wrappers over this, so the Monday-night scoring cadence and
 * the Tuesday-morning opening one cannot disagree about a week. Without a
 * current season there is nothing to converge and the function says so.
 */
export async function syncSideGameWeeks(
  now = new Date(),
): Promise<SideGameSyncReport> {
  const report: SideGameSyncReport = {
    message: '',
    scored: [],
    opened: [],
    warnings: [],
    errors: [],
  };

  const season = await getCurrentSeason();
  if (!season) {
    report.message = 'No current season';
    return report;
  }

  const currentWeek = await getCurrentNflWeek(season.year, now);

  await scoreDueWeeks(season.year, scoringCandidateWeeks(currentWeek), report);
  await scorePlayoffWeeks(season.year, currentWeek, report);
  await openDueWeeks(season.year, currentWeek, now, report);

  report.message = summarise(report);
  return report;
}

/**
 * Scores every candidate week each game still owes a score for. A game that is
 * not due skips itself; a game that throws is reported without stopping the
 * others, so one broken side game cannot leave the rest unscored.
 */
async function scoreDueWeeks(
  year: number,
  weeks: number[],
  report: SideGameSyncReport,
  games: SideGameScorer[] = SCORING_GAMES,
) {
  for (const week of weeks) {
    for (const game of games) {
      let action: SideGameAction;
      let warning: string | undefined;
      try {
        const outcome = await game.scoreWeek(year, week);
        if (outcome.status !== 'scored') continue;

        action = { game: game.game, week };
        if (outcome.detail) action.detail = outcome.detail;
        warning = outcome.warning;
      } catch (error) {
        report.errors.push(`${game.game} week ${week}: ${errorMessage(error)}`);
        continue;
      }

      report.scored.push(action);
      if (warning) {
        report.warnings.push(`${game.game} week ${week}: ${warning}`);
      }
      await alertWeek(action, report, 'scored');
    }
  }
}

/**
 * The playoffs, scored for the Parlay Challenge alone, as the regular season
 * is: each Monday night, a round whose games are all complete. Through the
 * playoffs the current week stays on 18, so every round is a candidate then;
 * the scorer skips a round that does not exist, is not open, or is scored, and
 * waits on one still in play. Scoring reads Sleeper only, never the Odds API.
 * A season without playoffs has nothing to score.
 */
async function scorePlayoffWeeks(
  year: number,
  currentWeek: number | null,
  report: SideGameSyncReport,
) {
  if (currentWeek !== LAST_REGULAR_SEASON_WEEK) return;
  if (!parlayBoards(year).includes('playoffs')) return;
  const weeks = Object.keys(PLAYOFF_GAMES).map(Number).reverse();
  await scoreDueWeeks(year, weeks, report, [parlayChallengeScorer]);
}

/**
 * The opening phase runs after scoring, so a Tuesday-morning run scores the
 * week just finished before opening the next one.
 *
 * Only the coming NFL week is considered. Weeks 1-17 go to every opener;
 * past week 17 only the Parlay Challenge opens, in the playoffs of a season
 * that has them (see `openPlayoffWeek`). The stored
 * schedule decides which week that is: normally `getCurrentNflWeek` already
 * points at the next week, but on the Tuesday morning before its games have
 * been stored it still points at the finished week, and every one of those
 * games has kicked off. Then the next week is the coming one, because NFL weeks
 * are contiguous.
 *
 * That week's games are synced before it is opened and then re-read, so the
 * opener does not depend on anyone having pressed "Resync NFL Games". A game
 * that throws is reported without stopping the others, mirroring scoring.
 */
async function openDueWeeks(
  year: number,
  currentWeek: number | null,
  now: Date,
  report: SideGameSyncReport,
) {
  if (currentWeek === null) return;

  const week = await comingNflWeek(year, currentWeek, now);
  if (week > LAST_AUTOMATED_WEEK) {
    await openPlayoffWeek(year, week, now, report);
    return;
  }

  await syncNflGameWeek(year, [week]);
  const games = await getWeekNflGames(year, week);
  if (games.length === 0) return;

  await runOpeners(
    OPENING_GAMES,
    year,
    week,
    games[0].gameStartTime,
    now,
    report,
  );
}

/**
 * Week 18 and the playoffs, for the Parlay Challenge alone: the other side
 * games stop at week 17 (ADR 0001).
 *
 * `getCurrentNflWeek` reads weeks 1 to 18 only, so through the playoffs it
 * stays on 18. The coming round is found from Sleeper instead: each round from
 * the first after week 18 is synced in turn, a round whose games have all
 * kicked off is passed over, and the first with a game still to play is the
 * coming one. A round with no games yet stops the search: Sleeper lists its
 * matchups as "TBD" until the round before is over, and those are never
 * stored. So does a round Sleeper lists only part of; if it is still short by
 * the Wednesday morning after the round before, one admin alert goes out.
 * None of this calls the Odds API; the opener decides that. In a season without
 * playoffs no round is even synced, since no other game uses them.
 */
async function openPlayoffWeek(
  year: number,
  fromWeek: number,
  now: Date,
  report: SideGameSyncReport,
) {
  if (!parlayBoards(year).includes('playoffs')) return;

  for (
    let week = Math.max(fromWeek, FIRST_POSTSEASON_WEEK);
    week <= SUPER_BOWL_WEEK;
    week++
  ) {
    await syncNflGameWeek(year, [week]);
    const games = await getWeekNflGames(year, week);
    if (games.length > 0 && games.every(game => game.gameStartTime <= now)) {
      continue;
    }
    if (games.length < (PLAYOFF_GAMES[week] ?? 1)) {
      await alertShortRound(year, week, games.length, now, report);
      return;
    }

    await runOpeners(
      [parlayChallengeOpener],
      year,
      week,
      games[0].gameStartTime,
      now,
      report,
    );
    return;
  }
}

/**
 * The one alert for a playoff round Sleeper still lists only part of; see
 * `alertIncompleteBracket`. A failure is reported, never thrown.
 */
async function alertShortRound(
  year: number,
  week: number,
  storedGames: number,
  now: Date,
  report: SideGameSyncReport,
) {
  try {
    const outcome = await alertIncompleteBracket(year, week, storedGames, now);
    if (outcome.warning) report.warnings.push(outcome.warning);
  } catch (error) {
    report.errors.push(`Parlay Challenge week ${week}: ${errorMessage(error)}`);
  }
}

/**
 * Runs each opener on one week. A game that throws is reported without
 * stopping the others, mirroring scoring.
 */
async function runOpeners(
  openers: SideGameOpener[],
  year: number,
  week: number,
  firstGameStart: Date,
  now: Date,
  report: SideGameSyncReport,
) {
  for (const game of openers) {
    let action: SideGameAction;
    try {
      const outcome = await game.openWeek(year, week, firstGameStart, now);
      // A module reports non-fatal trouble itself, such as a first-failure
      // alert it could not post; the writes it made must still stand.
      if (outcome.warning) report.warnings.push(outcome.warning);
      if (outcome.status !== 'opened') continue;

      action = { game: game.game, week };
      if (outcome.detail) action.detail = outcome.detail;
    } catch (error) {
      report.errors.push(`${game.game} week ${week}: ${errorMessage(error)}`);
      continue;
    }

    report.opened.push(action);
    await alertWeek(action, report, 'opened');
  }
}

/**
 * The week the opener should consider: normally the current NFL week, or the
 * one after it when the current week has no stored games or has entirely
 * kicked off.
 */
async function comingNflWeek(
  year: number,
  currentWeek: number,
  now: Date,
): Promise<number> {
  const games = await getWeekNflGames(year, currentWeek);
  const finished =
    games.length === 0 || games.every(game => game.gameStartTime <= now);

  return finished ? currentWeek + 1 : currentWeek;
}

/**
 * Posts one alert per opened or scored week. The week is already written by
 * then, so a Discord outage is a warning in the report rather than a failure
 * that would undo the write.
 */
async function alertWeek(
  action: SideGameAction,
  report: SideGameSyncReport,
  verb: 'opened' | 'scored',
) {
  const detail = action.detail ? ` ${action.detail}` : '';

  try {
    const result = await postAdminAlert(
      `**${action.game}** week ${action.week} has been ${verb}.${detail}`,
    );
    if (result.status === 'skipped') console.warn(result.reason);
  } catch (error) {
    report.warnings.push(
      `Admin alert failed for ${action.game} week ${
        action.week
      }: ${errorMessage(error)}`,
    );
  }
}

function summarise(report: SideGameSyncReport) {
  const parts = [
    report.scored.length && `scored ${report.scored.length} weeks`,
    report.opened.length && `opened ${report.opened.length} weeks`,
    report.errors.length && `${report.errors.length} errors`,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(', ') : 'Nothing to do';
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
