import { decimalToAmerican } from './odds';
import { FIRST_POSTSEASON_WEEK } from '~/utils/nfl-weeks';

/**
 * The Parlay Challenge leaderboard ranks hits, not members: every parlay that
 * hit is a row, ranked by its odds. One long hit beats any number of short
 * ones, and a member with the three longest hits holds the top three places.
 *
 * The regular season and the playoffs are separate boards, and a season may
 * have only one of them (`parlayBoards` in `launch.ts`). Playoff rounds
 * continue the week numbering: 19 to 22, Wild Card to the Super Bowl.
 */

export type ParlayPhase = 'regular' | 'playoffs';

export const phaseOf = (weekNumber: number): ParlayPhase =>
  weekNumber >= FIRST_POSTSEASON_WEEK ? 'playoffs' : 'regular';

export const PHASE_LABEL: Record<ParlayPhase, string> = {
  regular: 'Regular Season',
  playoffs: 'Playoffs',
};

const ROUNDS = ['Wild Card', 'Divisional', 'Conference', 'Super Bowl'];

/** "Week 6", or a playoff round's name. */
export function weekLabel(weekNumber: number): string {
  return weekNumber >= FIRST_POSTSEASON_WEEK
    ? ROUNDS[weekNumber - FIRST_POSTSEASON_WEEK] ?? `Week ${weekNumber}`
    : `Week ${weekNumber}`;
}

type HitInput = {
  parlayId: string;
  userId: string;
  weekNumber: number;
  legs: number;
  decimalOdds: number;
};

export type HitRow = HitInput & { rank: number; americanOdds: number };

/**
 * The hits of one board, longest first. Each board crowns its own champion, so
 * hits at the same American odds go by the most legs, pushed and voided ones
 * included, then by the most hits their member has on this board. Hits equal
 * on all three share a rank; among them the earlier week is listed first.
 */
export function hitLeaderboard(hits: HitInput[]): HitRow[] {
  const hitsBy = new Map<string, number>();
  for (const { userId } of hits) {
    hitsBy.set(userId, (hitsBy.get(userId) ?? 0) + 1);
  }
  const byRank = (a: Omit<HitRow, 'rank'>, b: Omit<HitRow, 'rank'>) =>
    b.americanOdds - a.americanOdds ||
    b.legs - a.legs ||
    hitsBy.get(b.userId)! - hitsBy.get(a.userId)!;

  const rows = hits
    .map(hit => ({ ...hit, americanOdds: decimalToAmerican(hit.decimalOdds) }))
    .sort((a, b) => byRank(a, b) || a.weekNumber - b.weekNumber);

  let rank = 0;
  return rows.map((row, index) => {
    if (index === 0 || byRank(rows[index - 1], row) !== 0) {
      rank = index + 1;
    }
    return { ...row, rank };
  });
}
