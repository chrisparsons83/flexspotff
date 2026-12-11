import { runJob } from '../app/libs/job-runner.server.js';
import { syncLeagueScores } from '../app/libs/league-scores/sync.server.js';

/**
 * Hourly backfill of league and Cup scores for the current and previous NFL
 * week. Scheduled in app/utils/jobs.ts (hourly).
 *
 * The live monitor only rescores while a game is in progress, so without this a
 * final score that Sleeper settles after the whistle, or a stat correction days
 * later, would stay wrong in `TeamGame` until an admin pressed Resync. A week
 * with a game in progress is left to the monitor.
 */
runJob('sync-league-scores', async () => {
  console.log('Starting league scores sync job...');

  const result = await syncLeagueScores();

  console.log(
    `League scores sync job completed: weeks synced ${
      result.weeksSynced.join(', ') || 'none'
    } for ${result.year}.`,
  );

  return result;
});
