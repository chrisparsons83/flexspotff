import type { SurvivorPoolFigures } from './figures';
import type { WriteupMember } from './text';
import type { SurvivorPickResult } from '~/libs/survivor/standings';
import { entryLabel, summarizeWeeks } from '~/libs/survivor/views';

/**
 * Which weeks a Survivor pool is played in, when one of them can be written
 * up, and what happened in it. Kept apart from the database so it can be
 * tested on its own.
 */

export type WriteupPool = {
  id: string;
  name: string;
  startWeek: number;
  isComplete: boolean;
  lastSyncedAt: Date | null;
  entries: {
    id: string;
    displayName: string | null;
    user: { id: string; discordId: string; discordName: string } | null;
    eliminatedWeek: number | null;
    survivedWeek: number;
    finish: number | null;
    picks: { week: number; team: string; result: SurvivorPickResult }[];
  }[];
};

/**
 * An NFL game is over by this long after kickoff. The stored games say whether
 * they are complete but not when they ended, so this is what tells a sync made
 * since the last one from a sync made during it.
 */
const GAME_LENGTH_MS = 4 * 60 * 60 * 1000;

/**
 * The week a pool was decided in, or null while it is still going: the week the
 * last of the others went out, or the last one picked in when the season ended
 * with more than one left.
 */
export function decidedWeek(pool: WriteupPool): number | null {
  if (!pool.isComplete) return null;
  const alive = pool.entries.filter(entry => entry.eliminatedWeek === null);
  return Math.max(
    pool.startWeek,
    ...(alive.length > 1
      ? pool.entries.flatMap(entry => entry.picks.map(pick => pick.week))
      : pool.entries.map(entry => entry.eliminatedWeek ?? 0)),
  );
}

/**
 * Whether a pool was being played in a week. One nobody has picked in yet has
 * not started, and one that is decided is over, even though its last entry can
 * keep picking.
 */
export function isPoolRunning(pool: WriteupPool, week: number): boolean {
  if (!pool.entries.some(entry => entry.picks.length > 0)) return false;
  return week >= pool.startWeek && week <= (decidedWeek(pool) ?? Infinity);
}

/**
 * Why a Survivor week cannot be posted yet, or null when it can. Nothing marks
 * one as scored, so it is ready once its games are over and every pool running
 * that week has synced since, with no pick left to settle.
 */
export function survivorNotReady(
  week: number,
  pools: WriteupPool[],
  games: { status: string; gameStartTime: Date }[],
): string | null {
  if (games.length === 0 || games.some(game => game.status !== 'complete')) {
    return `Week ${week} still has NFL games to finish.`;
  }
  const gamesOver =
    Math.max(...games.map(game => game.gameStartTime.getTime())) +
    GAME_LENGTH_MS;
  for (const pool of pools) {
    if ((pool.lastSyncedAt?.getTime() ?? 0) < gamesOver) {
      return `${pool.name} has not synced since week ${week}’s games finished. It syncs every hour.`;
    }
    const pending = pool.entries.some(entry =>
      entry.picks.some(pick => pick.week === week && pick.result === 'PENDING'),
    );
    if (pending) return `${pool.name} still has week ${week} picks to settle.`;
  }
  return null;
}

const toMember = (entry: WriteupPool['entries'][number]): WriteupMember => ({
  discordId: entry.user?.discordId ?? null,
  name: entryLabel(entry),
});

/** How one week of a pool went, as it stood at the end of that week. */
export function survivorPoolFigures(
  pool: WriteupPool,
  week: number,
): SurvivorPoolFigures {
  const entries = [...pool.entries].sort((a, b) =>
    entryLabel(a).localeCompare(entryLabel(b)),
  );
  const summary =
    summarizeWeeks(pool.startWeek, entries).find(row => row.week === week) ??
    null;
  return {
    id: pool.id,
    name: pool.name,
    summary,
    out: entries
      .filter(entry => entry.eliminatedWeek === week)
      .map(entry => ({
        member: toMember(entry),
        team: entry.picks.find(pick => pick.week === week)?.team ?? null,
      })),
    left: entries
      .filter(
        entry => entry.eliminatedWeek === null || entry.eliminatedWeek > week,
      )
      .map(toMember),
    winners:
      decidedWeek(pool) === week
        ? entries.filter(entry => entry.finish === 1).map(toMember)
        : null,
  };
}
