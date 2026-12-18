import { decimalToAmerican } from './odds';
import {
  FIRST_POSTSEASON_WEEK,
  LAST_AUTOMATED_WEEK,
  SUPER_BOWL_WEEK,
} from '~/utils/nfl-weeks';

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

/** A place out of a field, of members for a finish or of hits for a hit rank. */
export type Place = { rank: number; fieldSize: number; tied: boolean };

/**
 * Each member's two places on a leaderboard: their **finish** among the members
 * who hit, ranked by their best hits, and their best hit's **hit rank** among
 * every hit. Members whose best hits share a rank share a finish, and the next
 * member is placed after all of them, as tied hits are. A member with the 4th
 * longest hit, behind three by one other member, finishes 2nd at hit rank 4th.
 */
export function memberPlaces(
  rows: HitRow[],
): Map<string, { finish: Place; hitRank: Place }> {
  // Rows come longest first, so a member's first row is their best hit.
  const best = new Map<string, number>();
  for (const row of rows) {
    if (!best.has(row.userId)) best.set(row.userId, row.rank);
  }
  const bests = [...best.values()];
  const count = (ranks: number[], rank: number) =>
    ranks.filter(other => other === rank).length;
  const hitRanks = rows.map(row => row.rank);

  return new Map(
    [...best].map(([userId, rank]) => [
      userId,
      {
        finish: {
          rank: 1 + bests.filter(other => other < rank).length,
          fieldSize: bests.length,
          tied: count(bests, rank) > 1,
        },
        hitRank: {
          rank,
          fieldSize: rows.length,
          tied: count(hitRanks, rank) > 1,
        },
      },
    ]),
  );
}

/** The week each board ends on: week 17 (the game has no week 18), or the Super Bowl. */
const LAST_WEEK: Record<ParlayPhase, number> = {
  regular: LAST_AUTOMATED_WEEK,
  playoffs: SUPER_BOWL_WEEK,
};

/**
 * Whether a season is settled, so its leader is its champion. Every week that
 * opened must be scored, and the season's last board must have played its last
 * week: without that, a 2027 season with weeks 1 to 4 scored would look over.
 *
 * The season state (`getSeasonState`) is no use here: it ignores the
 * postseason, so it would crown the 2026 champion on Wild Card weekend.
 */
export function parlaySeasonOver(
  boards: ParlayPhase[],
  weeks: { weekNumber: number; isOpen: boolean; isWeekScored: boolean }[],
): boolean {
  const opened = weeks.filter(week => week.isOpen);
  const lastBoard = boards[boards.length - 1];
  if (opened.length === 0 || !lastBoard) return false;
  return (
    opened.every(week => week.isWeekScored) &&
    opened.some(week => week.weekNumber === LAST_WEEK[lastBoard])
  );
}
