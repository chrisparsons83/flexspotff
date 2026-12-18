/**
 * The rules for building a parlay, kept apart from the page so the entry form
 * and the server's save check apply the same ones.
 */
import { lineKey } from './lines';
import { SUPER_BOWL_WEEK } from '~/utils/nfl-weeks';

export const PARLAYS_PER_WEEK = 3;
export const MIN_LEGS = 3;
/** May go later; see docs/parlay/plan.md. */
export const MAX_LEGS = 15;

/** One game makes for one parlay: Super Bowl week allows only that. */
export const parlaysForWeek = (weekNumber: number) =>
  weekNumber === SUPER_BOWL_WEEK ? 1 : PARLAYS_PER_WEEK;

/** What the rules need to know about a line on the slip. */
export type SlipLine = {
  id: string;
  /**
   * Lines in the same group are sides of one bet (both teams of a spread, the
   * over and under of a total), so a parlay holds at most one of them.
   */
  group: string;
  priceAmerican: number;
  kickoff: Date;
  /** For the one-side-per-game rule; lines without them are not checked. */
  gameId?: string;
  market?: string;
  /** A team's full name on a moneyline or spread. */
  selection?: string;
  /** The spread's points, for the contradiction check. */
  point?: number | null;
  /** For the first and anytime scorer check. */
  playerName?: string | null;
};

/**
 * Whether two legs back opposite teams of one game in a way that cannot both
 * win: one team's moneyline with the other giving points, or at a pick'em.
 * Taking the points with the other team's moneyline can: both win when the
 * favourite wins by less than the spread. Two sides of one spread or one
 * moneyline are one bet, which the group rule already stops.
 */
function contradicts(a: SlipLine, b: SlipLine): boolean {
  if (!a.gameId || a.gameId !== b.gameId || a.selection === b.selection) {
    return false;
  }
  const [spread, moneyline] =
    a.market === 'spreads' ? [a, b] : b.market === 'spreads' ? [b, a] : [];
  return !!spread && moneyline?.market === 'h2h' && (spread.point ?? 0) <= 0;
}

const hasContradiction = (legs: SlipLine[]) =>
  legs.some((a, i) => legs.slice(i + 1).some(b => contradicts(a, b)));

/**
 * A player who scores first has also scored anytime, so his Anytime TD on
 * top of his First TD cannot lose on its own, yet would raise the payout.
 */
function backsScorerTwice(legs: SlipLine[]): boolean {
  const scorers = (market: string) =>
    new Set(
      legs
        .filter(leg => leg.market === market && leg.playerName)
        .map(leg => leg.playerName),
    );
  const first = scorers('player_1st_td');
  return [...scorers('player_anytime_td')].some(name => first.has(name));
}

/**
 * Adds the line, or takes it off if it is already there. Taking the other side
 * of a bet already on the slip swaps it, as a sportsbook does. A full slip is
 * returned as it was.
 */
export function toggleLine<T extends SlipLine>(legs: T[], line: T): T[] {
  if (legs.some(leg => leg.id === line.id)) {
    return legs.filter(leg => leg.id !== line.id);
  }
  const others = legs.filter(leg => leg.group !== line.group);
  if (others.length >= MAX_LEGS) return legs;
  return [...others, line];
}

/** When the parlay locks: the kickoff of its earliest leg. */
export function locksAt(legs: SlipLine[]): Date | null {
  if (legs.length === 0) return null;
  return new Date(Math.min(...legs.map(leg => leg.kickoff.getTime())));
}

/** Whether the parlay can no longer change. */
export function isLocked(legs: SlipLine[], now: Date): boolean {
  const lock = locksAt(legs);
  return lock !== null && lock <= now;
}

/**
 * Why the parlay cannot be saved yet, in a sentence a member can act on, or
 * nothing when it can.
 */
export function slipProblem(legs: SlipLine[], now: Date): string | null {
  if (legs.some(leg => leg.kickoff <= now)) {
    return 'A game on this parlay has kicked off. Take that leg off to save.';
  }
  if (hasContradiction(legs)) {
    return 'Those legs cannot both win: one team giving points and the other team winning outright.';
  }
  if (backsScorerTwice(legs)) {
    return 'A first touchdown scorer has already scored anytime. Take one of those legs off.';
  }
  if (legs.length < MIN_LEGS) {
    return `Add at least ${MIN_LEGS} legs.`;
  }
  return null;
}

/**
 * The server's check on a submitted parlay: everything the slip checks, plus
 * what a hand-made request could get past it. A withdrawn line is a price that
 * has moved since the page loaded; `name` is what the member knows it by.
 */
export function saveProblem(
  legs: (SlipLine & { isWithdrawn: boolean; name: string })[],
  now: Date,
): string | null {
  const moved = legs.filter(leg => leg.isWithdrawn).map(leg => leg.name);
  if (moved.length > 0) {
    // British English for "A, B and C", as the rest of the site lists things.
    const names = new Intl.ListFormat('en-GB').format(moved);
    return moved.length === 1
      ? `The price moved on ${names}. Take that leg off and add it again at the new price.`
      : `The prices moved on ${names}. Take those legs off and add them again at the new prices.`;
  }
  if (new Set(legs.map(leg => leg.group)).size < legs.length) {
    return 'A parlay can hold only one side of each bet.';
  }
  if (legs.length > MAX_LEGS) {
    return `A parlay can have at most ${MAX_LEGS} legs.`;
  }
  return slipProblem(legs, now);
}

export type Bet = Parameters<typeof lineKey>[0];

/**
 * The first of a member's other parlays holding exactly these bets, in any
 * order. Bets are compared rather than line IDs, since a price that moves
 * comes back as a new line and would let the same parlay through again.
 */
export function sameParlay<T extends { legs: { line: Bet }[] }>(
  bets: Bet[],
  others: T[],
): T | undefined {
  const keys = new Set(bets.map(lineKey));
  return others.find(
    ({ legs }) =>
      legs.length === keys.size &&
      legs.every(leg => keys.has(lineKey(leg.line))),
  );
}
