import { runJob } from '../app/libs/job-runner.server.js';
import { checkSleeperAuthToken } from '../app/libs/roster-locks/token-check.server.js';

/**
 * Checks that the commissioner's Sleeper login still works. Scheduled in
 * app/utils/jobs.ts.
 */
runJob('check-sleeper-token', async () => {
  const { success, message } = await checkSleeperAuthToken();
  console.log(message);
  return { success, message };
});
