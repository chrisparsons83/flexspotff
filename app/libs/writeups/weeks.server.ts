import type { WriteupGame } from './games';
import { WRITEUP_GAME_KEYS } from './games';
import { isPoolRunning, survivorNotReady } from './survivor';
import { prisma } from '~/db.server';
import { getLocksWeeksByYear } from '~/models/locksweek.server';
import { getCurrentNflWeek } from '~/models/nflgame.server';
import { getPoolWeeksByYear } from '~/models/poolweek.server';
import { getQBStreamingWeeks } from '~/models/qbstreamingweek.server';
import { getSurvivorPoolsByYear } from '~/models/survivor.server';
import { getWriteupsByYear, writeupStatus } from '~/models/writeup.server';

/** A week a game can have a writeup for, and whether it can be posted yet. */
export type WriteupWeek = { week: number; scored: boolean };

const newestFirst = (a: WriteupWeek, b: WriteupWeek) => b.week - a.week;

async function dfsSurvivorWeeks(
  year: number,
  currentWeek: number,
): Promise<WriteupWeek[]> {
  const rows = await prisma.dFSSurvivorUserWeek.groupBy({
    by: ['week', 'isScored'],
    where: { year },
  });
  const scored = new Set(rows.filter(row => row.isScored).map(row => row.week));
  // Joining makes a row for every week of the season, so the ones still to
  // come are left out.
  return [...new Set(rows.map(row => row.week))]
    .filter(week => scored.has(week) || week <= currentWeek)
    .map(week => ({ week, scored: scored.has(week) }));
}

/** The weeks a pool was running, and the newest week whose games are over. */
async function survivorWeeks(year: number, currentWeek: number) {
  const [pools, games] = await Promise.all([
    getSurvivorPoolsByYear(year),
    prisma.nFLGame.findMany({
      where: { year },
      select: { week: true, status: true, gameStartTime: true },
    }),
  ]);
  const weeks: WriteupWeek[] = [];
  let newestPlayed = 0;
  for (let week = 1; week <= currentWeek; week++) {
    const weekGames = games.filter(game => game.week === week);
    if (
      weekGames.length > 0 &&
      weekGames.every(game => game.status === 'complete')
    ) {
      newestPlayed = week;
    }
    const running = pools.filter(pool => isPoolRunning(pool, week));
    if (running.length === 0) continue;
    weeks.push({
      week,
      scored: survivorNotReady(week, running, weekGames) === null,
    });
  }
  return { weeks, newestPlayed };
}

/**
 * Every week of the season each game can have a writeup for, newest first. A
 * Survivor week with no pool running is not one.
 */
async function loadWeeks(year: number) {
  const currentWeek = (await getCurrentNflWeek(year, new Date())) ?? 0;
  const [qbWeeks, poolWeeks, locksWeeks, dfsWeeks, survivor] =
    await Promise.all([
      getQBStreamingWeeks(year),
      getPoolWeeksByYear(year),
      getLocksWeeksByYear(year),
      dfsSurvivorWeeks(year, currentWeek),
      survivorWeeks(year, currentWeek),
    ]);
  const weeks: Record<WriteupGame, WriteupWeek[]> = {
    QB_STREAMING: qbWeeks.map(({ week, isScored }) => ({
      week,
      scored: isScored,
    })),
    SPREAD_POOL: poolWeeks.map(({ weekNumber, isWeekScored }) => ({
      week: weekNumber,
      scored: isWeekScored,
    })),
    LOCKS: locksWeeks.map(({ weekNumber, isWeekScored }) => ({
      week: weekNumber,
      scored: isWeekScored,
    })),
    DFS_SURVIVOR: dfsWeeks,
    SURVIVOR: survivor.weeks,
  };
  for (const game of WRITEUP_GAME_KEYS) weeks[game].sort(newestFirst);
  return { weeks, newestPlayed: survivor.newestPlayed };
}

/** Every game's weeks with how far each one's writeup has got. */
export async function getWriteupOverview(year: number) {
  const [{ weeks }, writeups] = await Promise.all([
    loadWeeks(year),
    getWriteupsByYear(year),
  ]);
  const cells = WRITEUP_GAME_KEYS.flatMap(game =>
    weeks[game].map(({ week, scored }) => {
      const writeup = writeups.find(
        row => row.game === game && row.week === week,
      );
      return {
        game,
        week,
        scored,
        status: writeupStatus(writeup),
        postedBy: writeup?.postedBy?.discordName ?? null,
      };
    }),
  );
  return [...new Set(cells.map(cell => cell.week))]
    .sort((a, b) => b - a)
    .map(week => ({ week, games: cells.filter(cell => cell.week === week) }));
}

/**
 * How many writeups are done for each game's newest scored week, for the admin
 * home page. Posted and skipped both count as done. Null when there is nothing
 * to write up.
 */
export async function getWriteupProgress(year: number) {
  const [{ weeks, newestPlayed }, writeups] = await Promise.all([
    loadWeeks(year),
    getWriteupsByYear(year),
  ]);
  const due = WRITEUP_GAME_KEYS.flatMap(game => {
    // Once its pools are over Survivor is not counted, rather than its last
    // week being asked for until the season ends.
    const over =
      game === 'SURVIVOR' &&
      !weeks.SURVIVOR.some(({ week }) => week === newestPlayed);
    const newest = weeks[game].find(week => week.scored);
    return newest && !over ? [{ game, week: newest.week }] : [];
  });
  if (due.length === 0) return null;

  const statuses = due.map(({ game, week }) =>
    writeupStatus(writeups.find(row => row.game === game && row.week === week)),
  );
  return {
    week: Math.max(...due.map(({ week }) => week)),
    total: due.length,
    done: statuses.filter(status => status === 'posted' || status === 'skipped')
      .length,
  };
}
