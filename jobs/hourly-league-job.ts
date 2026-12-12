import type { JobResult } from '../app/libs/job-runner.server.js';
import { runJob } from '../app/libs/job-runner.server.js';
import { getActiveNflGames } from '../app/models/nflgame.server.js';

/**
 * The shared body of the hourly guillotine and best ball jobs.
 *
 * While a game is in progress the score monitor already syncs every guillotine
 * and best ball league every five minutes, so an hourly run would only repeat
 * its Sleeper calls. It stands down instead, and says so in its report. A
 * skipped run is still a success, so the scheduler page never reads it as a
 * failure. The monitor's run covers the league.
 */
export function runHourlyLeagueJob(
  name: string,
  job: () => Promise<JobResult | void>,
) {
  return runJob(name, async () => {
    const gamesInProgress = (await getActiveNflGames())._count.id;
    if (gamesInProgress > 0) {
      const message = `Skipped: ${gamesInProgress} NFL ${
        gamesInProgress === 1 ? 'game is' : 'games are'
      } in progress, so the score monitor is keeping every league current.`;
      console.log(message);
      return { success: true, message };
    }

    return job();
  });
}
