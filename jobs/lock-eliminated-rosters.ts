import { runJob } from '../app/libs/job-runner.server.js';
import { lockEliminatedTeams } from '../app/libs/roster-locks/sync.server.js';
import { workerData } from 'worker_threads';

/**
 * Locks the Sleeper rosters of eliminated teams between the end of a playoff
 * week and waivers running. Scheduled in app/utils/jobs.ts; "Run Now" works at
 * any hour.
 */
runJob('lock-eliminated-rosters', async () => {
  const { message, warnings, errors } = await lockEliminatedTeams({
    scheduled: workerData?.trigger === 'scheduled',
  });

  const summary = [
    message,
    warnings.length > 0 && `warnings: ${warnings.join('; ')}`,
    errors.length > 0 && `errors: ${errors.join('; ')}`,
  ]
    .filter(Boolean)
    .join('; ');
  console.log(summary);

  return { success: errors.length === 0, message: summary };
});
