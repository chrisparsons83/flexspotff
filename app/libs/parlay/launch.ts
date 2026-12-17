import type { ParlayPhase } from './standings';
import { LAST_AUTOMATED_WEEK } from '~/utils/helpers';
import {
  FIRST_POSTSEASON_WEEK,
  LAST_REGULAR_SEASON_WEEK,
  SUPER_BOWL_WEEK,
} from '~/utils/nfl-weeks';

/**
 * The game launches with the 2026 playoffs. Before then nothing may open on
 * its own: an automated 2026 week 16 or 17 would start the game early and
 * spend a couple of hundred Odds API credits a week.
 */
export const PARLAY_LAUNCH = { year: 2026, week: FIRST_POSTSEASON_WEEK };

/** Whether the game had launched by this week, so the week can be played. */
export const parlayHasLaunched = (year: number, week: number): boolean =>
  year > PARLAY_LAUNCH.year ||
  (year === PARLAY_LAUNCH.year && week >= PARLAY_LAUNCH.week);

/**
 * The boards a season has: those with a week from the launch on. The season
 * the game launched in has only the playoffs, and earlier ones have none.
 */
export function parlayBoards(year: number): ParlayPhase[] {
  const boards: ParlayPhase[] = [];
  if (parlayHasLaunched(year, LAST_REGULAR_SEASON_WEEK)) boards.push('regular');
  if (parlayHasLaunched(year, SUPER_BOWL_WEEK)) boards.push('playoffs');
  return boards;
}

/**
 * Whether the weekly automation opens and scores this Parlay Challenge week.
 *
 * The regular season follows the other side games, weeks 1 to 17 (ADR 0001;
 * week 18 is left to an admin). The playoffs, weeks 19 to 22, are this game's
 * alone: the other side games stop at week 17. Nothing before the launch week.
 */
export function parlayAutomationCovers(year: number, week: number): boolean {
  if (!parlayHasLaunched(year, week)) return false;
  return (
    (week >= 1 && week <= LAST_AUTOMATED_WEEK) ||
    (week >= FIRST_POSTSEASON_WEEK && week <= SUPER_BOWL_WEEK)
  );
}

/**
 * How many games each playoff round has. A round is only opened once every
 * one is stored: Sleeper lists a game as "TBD" until its teams are known, and
 * those are never stored, so a half-set bracket would open half a board.
 */
export const PLAYOFF_GAMES: Record<number, number> = {
  [FIRST_POSTSEASON_WEEK]: 6,
  [FIRST_POSTSEASON_WEEK + 1]: 4,
  [FIRST_POSTSEASON_WEEK + 2]: 2,
  [SUPER_BOWL_WEEK]: 1,
};
