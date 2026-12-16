/**
 * The first season the weekly automation opens Parlay Challenge weeks.
 *
 * The game launches in the 2026 playoffs, which an admin runs by hand (the
 * automation stops at week 17), so nothing before then may open on its own:
 * an automated week 16 or 17 would start the game early and spend a couple of
 * hundred Odds API credits a week. From 2027 every regular-season week opens
 * on its Tuesday like the other side games.
 */
export const FIRST_AUTOMATED_PARLAY_SEASON = 2027;
