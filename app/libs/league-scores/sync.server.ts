import { syncSleeperWeeklyScores } from '~/libs/syncs.server';
import { getCurrentNflWeek, getLiveNflWeeks } from '~/models/nflgame.server';
import { getCurrentSeason } from '~/models/season.server';

export type LeagueScoresSync = {
  year: number;
  weeksSynced: number[];
};

/**
 * Re-syncs league scores for the current NFL week and the one before it.
 *
 * The live monitor only rewrites scores while an NFL game is in progress, so
 * without this the last score of a week can stay stale when Sleeper catches up
 * after the final whistle - and a stat correction days later never lands at
 * all. Cup totals are summed from `TeamGame`, so they recover with the leagues.
 *
 * A week with a game in progress is left to the monitor: it already rescores
 * that week every five minutes.
 */
export async function syncLeagueScores(
  now = new Date(),
): Promise<LeagueScoresSync> {
  const currentSeason = await getCurrentSeason();
  if (!currentSeason) {
    throw new Error('No active season currently');
  }

  const currentWeek = await getCurrentNflWeek(currentSeason.year, now);
  if (!currentWeek) {
    throw new Error(`No NFL schedule stored for ${currentSeason.year}`);
  }

  const previousWeek = Math.max(currentWeek - 1, 1);
  const liveWeeks = await getLiveNflWeeks(currentSeason.year);
  const weeksSynced: number[] = [];
  for (const week of new Set([previousWeek, currentWeek])) {
    if (liveWeeks.has(week)) continue;
    await syncSleeperWeeklyScores(currentSeason.year, week);
    weeksSynced.push(week);
  }

  return { year: currentSeason.year, weeksSynced };
}
