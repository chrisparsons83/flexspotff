/**
 * How NFL weeks are numbered here. The regular season is weeks 1 to 18, and
 * the postseason carries on from it: Wild Card is week 19, then the
 * Divisional round, the Conference championships and the Super Bowl as week
 * 22. Sleeper numbers the postseason from 1 again under its own season type,
 * so its weeks are translated at the API boundary and nowhere else.
 */
export const LAST_REGULAR_SEASON_WEEK = 18;
export const FIRST_POSTSEASON_WEEK = LAST_REGULAR_SEASON_WEEK + 1;
export const SUPER_BOWL_WEEK = LAST_REGULAR_SEASON_WEEK + 4;

/**
 * The last NFL week any weekly side game's automation touches. Week 18 and the
 * playoffs stay manual, and a stray 18th week must never be created.
 */
export const LAST_AUTOMATED_WEEK = 17;

type SleeperSeasonType = 'regular' | 'post';

/** Our week as Sleeper asks for it: its season type and its own week. */
export function toSleeperWeek(week: number): {
  seasonType: SleeperSeasonType;
  week: number;
} {
  return week > LAST_REGULAR_SEASON_WEEK
    ? { seasonType: 'post', week: week - LAST_REGULAR_SEASON_WEEK }
    : { seasonType: 'regular', week };
}

/** Sleeper's week under a season type, as our week. */
export function fromSleeperWeek(
  seasonType: SleeperSeasonType,
  week: number,
): number {
  return seasonType === 'post' ? week + LAST_REGULAR_SEASON_WEEK : week;
}
