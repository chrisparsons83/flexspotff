/**
 * Odds arithmetic for the Parlay Challenge. Lines arrive and are shown as
 * American odds; parlays are built and ranked in decimal odds, where a
 * parlay's odds are the product of its legs', adjusted for legs that share a
 * game (see ./correlation).
 */
import { type CorrelatedLeg, correlatedDecimalOdds } from './correlation';

export type ParlayLegResult = 'PENDING' | 'WON' | 'LOST' | 'PUSH' | 'VOID';
export type ParlayResult = 'PENDING' | 'WON' | 'LOST' | 'VOID';

/**
 * What one unit returns, stake included: -110 is 1.909, +150 is 2.5. American
 * odds between -100 and +100 do not exist, so they are refused rather than
 * turned into a negative return.
 */
export function americanToDecimal(american: number): number {
  if (!Number.isFinite(american) || Math.abs(american) < 100) {
    throw new RangeError(`${american} is not an American price.`);
  }
  return american > 0 ? 1 + american / 100 : 1 + 100 / -american;
}

/** The American price for decimal odds, rounded as a sportsbook shows it. */
export function decimalToAmerican(decimal: number): number {
  if (!Number.isFinite(decimal) || decimal <= 1) {
    throw new RangeError(`${decimal} is not decimal odds.`);
  }
  return decimal >= 2
    ? Math.round((decimal - 1) * 100)
    : Math.round(-100 / (decimal - 1));
}

/** "+1,250" or "-110", with the sign always shown. */
export function formatAmerican(american: number): string {
  const digits = Math.abs(american).toLocaleString('en-US');
  return american > 0 ? `+${digits}` : `-${digits}`;
}

/**
 * The parlay's odds as a member reads them, or nothing for an empty slip.
 * A single leg is still shown, so the slip reads while it is being built.
 */
export function formatParlayOdds(legs: CorrelatedLeg[]): string | null {
  if (legs.length === 0) return null;
  return formatAmerican(decimalToAmerican(correlatedDecimalOdds(legs)));
}

/**
 * Grades a parlay from its legs, as a sportsbook does: one lost leg loses it,
 * and a leg that pushed or was voided drops out, so the parlay is paid at the
 * odds of the legs left, priced as a same-game parlay where legs share a
 * game. With no legs left the parlay is void and scores
 * nothing either way.
 */
export function gradeParlay(
  legs: (CorrelatedLeg & { result: ParlayLegResult })[],
): { result: ParlayResult; decimalOdds: number } {
  const standing = legs.filter(
    leg => leg.result !== 'PUSH' && leg.result !== 'VOID',
  );
  // Same-game legs are priced together, so a dropped leg re-prices the rest.
  const decimalOdds = correlatedDecimalOdds(standing);

  if (standing.some(leg => leg.result === 'LOST')) {
    return { result: 'LOST', decimalOdds };
  }
  if (standing.length === 0) return { result: 'VOID', decimalOdds: 1 };
  if (standing.some(leg => leg.result === 'PENDING')) {
    return { result: 'PENDING', decimalOdds };
  }
  return { result: 'WON', decimalOdds };
}
