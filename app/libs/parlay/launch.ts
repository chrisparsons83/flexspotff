import { type ParlayPhase, phaseOf } from './standings';
import { LAST_AUTOMATED_WEEK } from '~/utils/helpers';
import { FIRST_POSTSEASON_WEEK, SUPER_BOWL_WEEK } from '~/utils/nfl-weeks';

/**
 * The seasons whose playoffs are played. The game launched with the 2026
 * playoffs and has run for the regular season alone since. To bring the
 * playoffs back for a season, add its year here: nothing else decides it.
 *
 * Years here are the season's, not the calendar's: the 2026 season's playoffs
 * are played in January and February 2027.
 */
const PLAYOFF_SEASONS = [2026];

/**
 * The first season whose regular season is played. Nothing may open on its own
 * before then: an automated 2026 week 16 or 17 would start the game early and
 * spend a couple of hundred Odds API credits a week.
 */
const FIRST_REGULAR_SEASON = 2027;

/** The boards a season has, in the order they are played. */
export function parlayBoards(year: number): ParlayPhase[] {
  const boards: ParlayPhase[] = [];
  if (year >= FIRST_REGULAR_SEASON) boards.push('regular');
  if (PLAYOFF_SEASONS.includes(year)) boards.push('playoffs');
  return boards;
}

/** Whether the season has the board this week belongs to. */
export const parlayWeekRuns = (year: number, week: number): boolean =>
  parlayBoards(year).includes(phaseOf(week));

/**
 * Whether the weekly automation opens and scores this Parlay Challenge week.
 *
 * The regular season follows the other side games, weeks 1 to 17 (ADR 0001;
 * week 18 is left to an admin). The playoffs, weeks 19 to 22, are this game's
 * alone: the other side games stop at week 17. Only weeks of a board the
 * season has.
 */
export function parlayAutomationCovers(year: number, week: number): boolean {
  if (!parlayWeekRuns(year, week)) return false;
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
