import { syncActiveBestBallLeagues } from '../app/libs/best-ball/sync.server.js';
import { getCurrentSeason } from '../app/models/season.server.js';
import { runHourlyLeagueJob } from './hourly-league-job.js';

/**
 * Keeps this season's best ball league current between games, picking up the
 * stat corrections Sleeper applies after a week ends. Stands down while the
 * live score monitor is already syncing it during games. Scheduled in
 * app/utils/jobs.ts.
 */
runHourlyLeagueJob('sync-best-ball', async () => {
  const season = await getCurrentSeason();
  if (!season) {
    console.log('No current season, skipping best ball sync');
    return { message: 'No current season' };
  }

  const errors = await syncActiveBestBallLeagues(season.year, {
    trigger: 'hourly',
  });
  for (const err of errors) {
    console.error(` - ${err}`);
  }

  const message = `Best ball league synced for ${season.year}`;
  console.log(message);
  return { message, errors };
});
