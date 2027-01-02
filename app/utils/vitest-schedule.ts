/** Monday night of each week, 00:15 UTC on the Tuesday, from 2026-09-15. */
export function mondayNightKickoff(week: number): number {
  return Date.UTC(2026, 8, 15 + (week - 1) * 7, 0, 15);
}
