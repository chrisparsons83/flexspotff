import { decimalToAmerican } from './odds';
import { FIRST_POSTSEASON_WEEK } from '~/utils/nfl-weeks';

/**
 * The Parlay Challenge leaderboard ranks hits, not members: every parlay that
 * hit is a row, ranked by its odds. One long hit beats any number of short
 * ones, and a member with the three longest hits holds the top three places.
 *
 * The regular season and the playoffs are separate boards. Playoff rounds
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
 * The hits of one board, longest first. Hits at the same American odds share
 * a rank; among them the earlier week is listed first.
 */
export function hitLeaderboard(hits: HitInput[]): HitRow[] {
  const rows = hits
    .map(hit => ({ ...hit, americanOdds: decimalToAmerican(hit.decimalOdds) }))
    .sort(
      (a, b) => b.americanOdds - a.americanOdds || a.weekNumber - b.weekNumber,
    );

  let rank = 0;
  return rows.map((row, index) => {
    if (index === 0 || rows[index - 1].americanOdds !== row.americanOdds) {
      rank = index + 1;
    }
    return { ...row, rank };
  });
}
