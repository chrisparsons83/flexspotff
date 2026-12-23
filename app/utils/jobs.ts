/**
 * The single source of truth for scheduled jobs.
 *
 * Every `name` here must match a file at `jobs/<name>.ts`. Three things read
 * this list, and they used to drift apart:
 *   - `app/services/scheduler.server.ts` registers them with Bree
 *   - `jobs/tsup.config.ts` derives its build entry points from it
 *   - `app/routes/admin.scheduler._index.tsx` renders the descriptions
 *
 * That last drift was expensive: a job was registered with Bree but never added
 * to the tsup entry list, so its `.cjs` never got built. Bree stats every job
 * path during `init()` and throws on the first miss, which took down the whole
 * scheduler process - not just the one job.
 */
export type ScheduledJob = {
  name: string;
  /** UTC unless `timezone` is set. The container has no TZ set. */
  cron: string;
  /**
   * IANA zone for a job that has to hold a wall-clock local time across DST.
   * Bree validates this and passes it through to its scheduler.
   */
  timezone?: string;
  description: string;
};

export const SCHEDULED_JOBS: ScheduledJob[] = [
  {
    name: 'sync-nfl-players',
    cron: '0 5 * * 2',
    description:
      'Syncs the NFL player database from Sleeper. Tuesdays at 05:00 UTC.',
  },
  {
    name: 'sync-leagues',
    cron: '0 7 * * 2',
    description:
      'Syncs every league in the current season - rosters, records, draft order, and ADP. Tuesdays at 07:00 UTC.',
  },
  {
    name: 'monitor-scores',
    cron: '*/5 * * * *',
    description:
      'Syncs NFL game state every 5 minutes while games are in progress or a kickoff is due, and hourly outside games, resyncing league, D12, guillotine and best ball scores, and DFS Survivor player points, whenever games are in progress. Between games, sync-league-scores picks up late scoring and Sleeper stat corrections for the current and previous week; the admin Resync buttons are only needed for older weeks.',
  },
  {
    name: 'sync-league-scores',
    cron: '30 * * * *',
    description:
      'Syncs league and Cup scores for the current and previous NFL week, picking up late in-game scoring and Sleeper stat corrections between games. Hourly at :30, skipping a week whose games are in progress.',
  },
  {
    name: 'sync-d12-scores',
    cron: '0 7 * * 2',
    description:
      'Full-season D12 backfill, to pick up weeks the live monitor missed and any late Sleeper corrections. Tuesdays at 07:00 UTC.',
  },
  {
    name: 'sync-guillotine',
    cron: '40 * * * *',
    description:
      'Syncs every guillotine league still running this season - chops, waiver claims and scores - so a Monday-night or Tuesday chop, and the waiver run just after midnight Thursday Pacific, show up without waiting for games. Stands down while games are live, since the score monitor syncs every league every 5 minutes then. Hourly at :40.',
  },
  {
    name: 'sync-best-ball',
    cron: '25 * * * *',
    description:
      "Syncs this season's Autodraft Best Ball Mania league - weekly best-ball scores and points for - picking up Sleeper's stat corrections between games. Stands down while games are live, since the score monitor syncs it every 5 minutes then. Hourly at :25.",
  },
  {
    name: 'sync-survivor',
    cron: '50 * * * *',
    description:
      "Syncs this season's Sleeper survivor pools - every pick, who is out and who is still alive. Picks lock at kickoff and results land as games end, so hourly is soon enough. Hourly at :50.",
  },
  {
    name: 'sync-player-scores',
    cron: '0 * * * *',
    description:
      "Refreshes every NFL player's DFS Survivor points and Sleeper projections, which the DFS Survivor entry picker sorts on. Only refreshes projections for a week with a game in progress, whose points the score monitor keeps up. Hourly.",
  },
  {
    name: 'sync-cup-lineups',
    cron: '10 * * * *',
    description:
      "Reads each team's lineup for cup weeks yet to start, or works out its best projected one if Sleeper's has a gap or a player on bye, so the bracket can project them. Only calls Sleeper during the cup. Hourly at :10, after sync-player-scores.",
  },
  {
    name: 'sync-qb-streaming',
    cron: '0 2,8,14,20 * * *',
    timezone: 'America/New_York',
    description:
      "Opens the coming week's QB Streaming at 8am ET on the Wednesday before its first game, then adds QBs who newly qualify and hides unpicked ones Sleeper projects at 0, until the last game starts. Posts what changed to the admin alerts channel. Every 6 hours, at 2am, 8am, 2pm and 8pm ET.",
  },
  {
    name: 'score-side-game-weeks',
    cron: '*/15 17-23 * * 1',
    timezone: 'America/Los_Angeles',
    description:
      "Scores every weekly side game once all of an NFL week's games are complete, which the stored schedule puts on Monday night, and posts one admin alert per scored week. Every 15 minutes from 5pm to 11:45pm PT on Mondays, covering the last kickoff through the final whistle.",
  },
  {
    name: 'open-side-game-weeks',
    cron: '0 2,8,14,20 * * *',
    timezone: 'America/New_York',
    description:
      "Opens each weekly side game at 8am ET on the Tuesday before its week's first kickoff, retrying not-ready weeks every six hours. The Tuesday-morning run scores the week just finished before opening the next, so it is also the backstop for a scheduler that was down on Monday night. Every 6 hours, at 2am, 8am, 2pm and 8pm ET.",
  },
  {
    name: 'post-waiver-report',
    cron: '20,35,50 0 * * 3',
    timezone: 'America/Los_Angeles',
    description:
      "Posts each league's waiver claims and failed bids to the waiver report channel. Wednesdays at 12:20am PT - the last league's batch lands around 12:14 - retrying at 12:35 and 12:50 for any league Sleeper has not finished processing.",
  },
  {
    name: 'lock-eliminated-rosters',
    cron: '*/15 * * * 1,2',
    timezone: 'America/Los_Angeles',
    description:
      'Locks the Sleeper roster of every team that can no longer win its league or finish as the sacko, once every game of a playoff week is complete, and posts who was locked to the admin alerts channel. Never unlocks a team, or locks one again after a commissioner unlocks it. Every 15 minutes from 5pm PT Monday until waivers run just after midnight Wednesday; does nothing outside the playoffs. Run Now works at any hour.',
  },
  {
    name: 'check-sleeper-token',
    cron: '0 9 * * 1',
    timezone: 'America/Los_Angeles',
    description:
      'Checks the commissioner login that locks rosters in Sleeper, and posts an admin alert when it is missing, rejected or within 30 days of expiring. Mondays at 9am PT, all year.',
  },
  {
    name: 'sync-member-profiles',
    cron: '15 * * * *',
    description:
      "Updates every member's name, avatar and roles to match the Discord server, catching any change the bot missed while it was down. Hourly at :15.",
  },
];

export const SCHEDULED_JOB_ENTRIES = SCHEDULED_JOBS.map(
  job => `jobs/${job.name}.ts`,
);
