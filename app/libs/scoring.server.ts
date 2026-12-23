import { syncActiveBestBallLeagues } from '~/libs/best-ball/sync.server';
import { syncD12Week } from '~/libs/d12-sync.server';
import { syncPlayerWeekPoints } from '~/libs/dfs-survivor/player-week-scores.server';
import { syncActiveGuillotineLeagues } from '~/libs/guillotine/sync.server';
import {
  getNflState,
  syncNflGameWeek,
  syncSleeperWeeklyScores,
} from '~/libs/syncs.server';
import { getD12SeasonByYear } from '~/models/d12season.server';
import { getActiveNflGames, getPreGameNflGames } from '~/models/nflgame.server';
import { createNflTeams } from '~/models/nflteam.server';
import { getCurrentSeason } from '~/models/season.server';

export type SyncReport = {
  synced: boolean;
  message: string;
  year?: number;
  week?: number;
  gamesInProgressBefore?: number;
  gamesInProgressAfter?: number;
  scoresResynced?: boolean;
  /** Per-league failures from the D12 sync. Empty when everything landed. */
  d12Errors?: string[];
  /** Per-league failures from the guillotine sync. */
  guillotineErrors?: string[];
  /** Failures and warnings from the best ball sync. */
  bestBallErrors?: string[];
  /** Why the DFS Survivor player points refresh failed, if it did. */
  dfsSurvivorError?: string;
};

/** A kickoff this close wakes the monitor outside its hourly check. */
const KICKOFF_WATCH_WINDOW_MS = 15 * 60 * 1000;

/** The monitor runs every five minutes, so its first run of an hour is 0-4. */
function isFirstRunOfHour(now: Date) {
  return now.getUTCMinutes() < 5;
}

/**
 * Whether this run has nothing to ask Sleeper. Outside games the monitor asks
 * once an hour, but keeps running every five minutes when a stored kickoff is
 * due or has already passed so the first score of a game is never delayed.
 */
async function isQuietTime(year: number, now = new Date()) {
  if (isFirstRunOfHour(now)) return false;
  const preGames = await getPreGameNflGames(year);
  return !preGames.some(
    game =>
      game.gameStartTime.getTime() <= now.getTime() + KICKOFF_WATCH_WINDOW_MS,
  );
}

/**
 * Pulls the current week's NFL game state, then resyncs every scoreboard that
 * depends on it.
 *
 * This is the single definition of "sync what's happening right now". It used
 * to exist twice - once in the scheduled monitor job and once in an API route -
 * and neither copy knew about D12, which is why the D12 leaderboard only moved
 * when an admin pressed a button.
 *
 * It rescores every five minutes while a game is in progress. Outside games it
 * only asks Sleeper in the first five minutes of each hour, unless a stored
 * game is already past kickoff or due to kick off within 15 minutes. The hourly
 * `sync-league-scores` job covers the current and previous week between games,
 * so the admin Resync buttons are only needed for weeks older than that window.
 */
export async function syncCurrentWeekScores({
  force = false,
}: {
  /**
   * Resync scores even when no game is in progress, and skip the quiet-time
   * gate. The scheduled job leaves this off so a quiet Tuesday costs almost
   * nothing. A human pressing "resync" means it, usually to rewrite a week
   * older than the current and previous ones, which `sync-league-scores`
   * already picks up on its own.
   */
  force?: boolean;
} = {}): Promise<SyncReport> {
  const currentSeason = await getCurrentSeason();
  if (!currentSeason) {
    return { synced: false, message: 'No current season found, skipping sync' };
  }
  const year = currentSeason.year;

  // Games in progress before the sync. A game that finished since the last run
  // is no longer InGame afterwards, so checking only after would miss the final
  // score of the last game of the day.
  const gamesInProgressBefore = (await getActiveNflGames())._count.id;

  // A forced resync always runs, and so does anything while a game is in
  // progress. Otherwise the monitor may sit this run out.
  if (!force && gamesInProgressBefore === 0 && (await isQuietTime(year))) {
    return {
      synced: true,
      message: `No games are in progress or due to kick off, so the score monitor waited for the next hourly check for ${year}.`,
      year,
      gamesInProgressBefore,
      gamesInProgressAfter: gamesInProgressBefore,
      scoresResynced: false,
    };
  }

  const nflGameState = await getNflState();
  const week = nflGameState.display_week;

  // Set up teams (required for sync)
  await createNflTeams();

  await syncNflGameWeek(year, [week]);

  const gamesInProgressAfter = (await getActiveNflGames())._count.id;
  const scoresResynced =
    force || gamesInProgressBefore > 0 || gamesInProgressAfter > 0;

  let d12Errors: string[] = [];
  let guillotineErrors: string[] = [];
  let bestBallErrors: string[] = [];
  let dfsSurvivorError: string | undefined;
  if (scoresResynced) {
    await syncSleeperWeeklyScores(year, week);

    // D12 runs its own Sleeper leagues on the same NFL week, so it resyncs off
    // the same trigger. A D12 season only exists for years the game has run.
    const d12Season = await getD12SeasonByYear(year);
    if (d12Season) {
      // A forced resync is an admin's, so it re-reads each league's settings
      // and owners rather than trusting what is stored.
      d12Errors = await syncD12Week(year, week, force ? 'admin' : 'live');
    }

    // Guillotine leagues are Sleeper leagues on the same NFL week too. Only
    // leagues still running are touched, so this is free once a season ends.
    try {
      // A forced resync is an admin's, so it re-reads every week.
      guillotineErrors = await syncActiveGuillotineLeagues(year, {
        trigger: force ? 'admin' : 'monitor',
      });
    } catch (e) {
      guillotineErrors = [e instanceof Error ? e.message : String(e)];
    }

    // Best ball is one more Sleeper league on the same week, and like the
    // guillotine is left alone once its season is over.
    try {
      // A forced resync is an admin's, so it re-reads every week.
      bestBallErrors = await syncActiveBestBallLeagues(year, {
        trigger: force ? 'admin' : 'monitor',
      });
    } catch (e) {
      bestBallErrors = [e instanceof Error ? e.message : String(e)];
    }

    // DFS Survivor's projected score reads each player's points, so they are
    // rescored from one stats call. Projections stay with the hourly sync.
    try {
      await syncPlayerWeekPoints(year, week);
    } catch (e) {
      dfsSurvivorError = e instanceof Error ? e.message : String(e);
    }
  }

  return {
    synced: true,
    message: scoresResynced
      ? `Scores synced for ${year} week ${week}. Games in progress before: ${gamesInProgressBefore}, after: ${gamesInProgressAfter}`
      : `NFL game state synced for ${year} week ${week}. No games in progress, so scores were left alone.`,
    year,
    week,
    gamesInProgressBefore,
    gamesInProgressAfter,
    scoresResynced,
    d12Errors,
    guillotineErrors,
    bestBallErrors,
    dfsSurvivorError,
  };
}
