import {
  type CorrelatedLeg,
  correlatedDecimalOdds,
  legCorrelation,
} from './correlation';
import { americanToDecimal, decimalToAmerican } from './odds';
import { MAX_LEGS } from './slip';
import { describe, expect, it } from 'vitest';

/**
 * Same-game parlays a member would build, checked for the direction a
 * sportsbook prices them: legs that tend to win together pay less than the
 * plain product, legs that pull apart pay more.
 */

const DAL = 'Dallas Cowboys';
const PHI = 'Philadelphia Eagles';

const leg = (
  market: string,
  selection: string,
  priceAmerican = -110,
  playerName: string | null = null,
  playerTeam: string | null = null,
): CorrelatedLeg => ({
  gameId: 'dal-phi',
  market,
  selection,
  priceAmerican,
  playerName,
  playerTeam,
});
const lamb = (market: string, selection: string, price = -110) =>
  leg(market, selection, price, 'CeeDee Lamb', DAL);
const dak = (market: string, selection: string, price = -110) =>
  leg(market, selection, price, 'Dak Prescott', DAL);
const saquon = (market: string, selection: string, price = -110) =>
  leg(market, selection, price, 'Saquon Barkley', PHI);

const receptionsOver = lamb('player_receptions', 'Over', -120);
const receptionsUnder = lamb('player_receptions', 'Under', -110);
const yardsOver = lamb('player_reception_yds', 'Over', -115);
const yardsUnder = lamb('player_reception_yds', 'Under', -115);
const yards80 = lamb('player_reception_yds_alternate', 'Over', 190);

const plain = (legs: CorrelatedLeg[]) =>
  legs.reduce((odds, l) => odds * americanToDecimal(l.priceAmerican), 1);
const american = (legs: CorrelatedLeg[]) =>
  decimalToAmerican(correlatedDecimalOdds(legs));

describe('one receiver’s receptions and receiving yards', () => {
  it('pays only a little more than either leg for both overs', () => {
    const legs = [receptionsOver, yardsOver];
    const odds = correlatedDecimalOdds(legs);
    expect(odds).toBeLessThan(plain(legs));
    // More than the longer leg alone, but nowhere near the plain +243.
    expect(odds).toBeGreaterThan(americanToDecimal(-115));
    expect(american(legs)).toBeGreaterThan(100);
    expect(american(legs)).toBeLessThan(170);
  });

  it('boosts fewer catches for more yards', () => {
    const legs = [receptionsUnder, yardsOver];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
    // Plain +257; pulling apart at -0.6 makes it about +460.
    expect(american(legs)).toBeGreaterThan(380);
    expect(american(legs)).toBeLessThan(550);
  });

  it('boosts more catches for fewer yards the same way', () => {
    const legs = [receptionsOver, yardsUnder];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
    expect(american(legs)).toBeGreaterThan(380);
  });

  it('pays little more for both unders, as for both overs', () => {
    const legs = [receptionsUnder, yardsUnder];
    expect(correlatedDecimalOdds(legs)).toBeLessThan(plain(legs));
    expect(american(legs)).toBeLessThan(170);
  });

  it('carries the boost to an alternate yards rung', () => {
    const against = [receptionsUnder, yards80];
    const along = [receptionsOver, yards80];
    expect(correlatedDecimalOdds(against)).toBeGreaterThan(plain(against));
    expect(correlatedDecimalOdds(along)).toBeLessThan(plain(along));
    // The along parlay still pays more than the rung alone.
    expect(correlatedDecimalOdds(along)).toBeGreaterThan(
      americanToDecimal(190),
    );
  });

  it('reads the pair at -0.6 one way and +0.6 the other', () => {
    expect(legCorrelation(receptionsUnder, yardsOver)).toBeCloseTo(-0.6);
    expect(legCorrelation(receptionsOver, yardsOver)).toBeCloseTo(0.6);
    expect(legCorrelation(receptionsUnder, yardsUnder)).toBeCloseTo(0.6);
  });
});

describe('other same-game stacks', () => {
  it('pays less for a QB, his receiver and the game over together', () => {
    const legs = [
      dak('player_pass_yds', 'Over'),
      yardsOver,
      leg('totals', 'Over'),
    ];
    expect(correlatedDecimalOdds(legs)).toBeLessThan(plain(legs));
  });

  it('pays more for a QB under with his receiver over', () => {
    const legs = [dak('player_pass_yds', 'Under'), yardsOver];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
  });

  it('pays more for a favourite’s moneyline with the underdog’s points', () => {
    const legs = [leg('h2h', DAL, -150), leg('spreads', PHI, -110)];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
  });

  it('pays less for a team’s moneyline with its own spread', () => {
    const legs = [leg('h2h', DAL, -150), leg('spreads', DAL, -110)];
    expect(correlatedDecimalOdds(legs)).toBeLessThan(plain(legs));
  });

  it('pays less for a runner’s rushing and his rushing plus receiving', () => {
    const legs = [
      saquon('player_rush_yds', 'Over'),
      saquon('player_rush_reception_yds', 'Over'),
    ];
    expect(correlatedDecimalOdds(legs)).toBeLessThan(plain(legs));
  });

  it('pays less for a runner to score and run for his yards', () => {
    const legs = [
      saquon('player_anytime_td', 'Yes', -150),
      saquon('player_rush_yds', 'Over'),
    ];
    expect(correlatedDecimalOdds(legs)).toBeLessThan(plain(legs));
  });

  it('pays more for a QB’s interception with his own team winning', () => {
    const legs = [
      dak('player_pass_interceptions', 'Over', 120),
      leg('h2h', DAL, -150),
    ];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
  });

  it('pays more for the game under with a receiver’s yards over', () => {
    const legs = [leg('totals', 'Under'), yardsOver];
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain(legs));
  });

  it('prices legs in other games as the plain product', () => {
    const elsewhere = { ...yardsOver, gameId: 'other-game' };
    const legs = [receptionsUnder, elsewhere];
    expect(correlatedDecimalOdds(legs)).toBeCloseTo(plain(legs), 6);
  });

  it('prices each game on its own, then multiplies', () => {
    const otherGame = (l: CorrelatedLeg) => ({ ...l, gameId: 'other-game' });
    const here = [receptionsUnder, yardsOver];
    const there = [receptionsOver, yardsOver].map(otherGame);
    expect(correlatedDecimalOdds([...here, ...there])).toBeCloseTo(
      correlatedDecimalOdds(here) * correlatedDecimalOdds(there),
      6,
    );
  });
});

/** Every leg the scenarios use, to check rules that hold for any pair. */
const EVERY_LEG: CorrelatedLeg[] = [
  receptionsOver,
  receptionsUnder,
  yardsOver,
  yardsUnder,
  yards80,
  dak('player_pass_yds', 'Over'),
  dak('player_pass_yds', 'Under'),
  dak('player_pass_tds', 'Over', 140),
  dak('player_pass_interceptions', 'Over', 120),
  saquon('player_rush_yds', 'Over'),
  saquon('player_rush_yds', 'Under'),
  saquon('player_rush_reception_yds', 'Over'),
  saquon('player_anytime_td', 'Yes', -150),
  saquon('player_1st_td', 'Yes', 450),
  leg('player_sacks', 'Over', 160, 'Micah Parsons', DAL),
  leg('player_field_goals', 'Over', -130, 'Jake Elliott', PHI),
  leg('h2h', DAL, -150),
  leg('h2h', PHI, 130),
  leg('spreads', DAL),
  leg('spreads', PHI),
  leg('totals', 'Over'),
  leg('totals', 'Under'),
];

const PAIRS = EVERY_LEG.flatMap((a, i) =>
  EVERY_LEG.slice(i + 1).map(b => [a, b] as const),
);

describe('rules that hold for every pair', () => {
  it('prices the same legs the same in any order', () => {
    const legs = EVERY_LEG.filter(
      l => l.selection !== 'Under' && l.selection !== PHI,
    ).slice(0, 6);
    const odds = correlatedDecimalOdds(legs);
    expect(correlatedDecimalOdds([...legs].reverse())).toBe(odds);
    expect(correlatedDecimalOdds([...legs.slice(3), ...legs.slice(0, 3)])).toBe(
      odds,
    );
  });

  it('reads the same correlation in either order', () => {
    for (const [a, b] of PAIRS) {
      expect(legCorrelation(a, b)).toBeCloseTo(legCorrelation(b, a), 12);
    }
  });

  it('keeps every correlation between -1 and 1', () => {
    for (const [a, b] of PAIRS) {
      expect(Math.abs(legCorrelation(a, b))).toBeLessThanOrEqual(1);
    }
  });

  it('flips the sign when one over becomes an under', () => {
    const flip = (l: CorrelatedLeg): CorrelatedLeg => ({
      ...l,
      selection: l.selection === 'Over' ? 'Under' : 'Over',
    });
    const overs = EVERY_LEG.filter(
      l => l.selection === 'Over' && l.market !== 'totals',
    );
    for (const a of overs) {
      for (const b of overs) {
        if (a === b) continue;
        expect(legCorrelation(flip(a), b)).toBeCloseTo(
          -legCorrelation(a, b),
          12,
        );
        expect(legCorrelation(flip(a), flip(b))).toBeCloseTo(
          legCorrelation(a, b),
          12,
        );
      }
    }
  });

  it('pays at least the longest leg, since both must win', () => {
    for (const [a, b] of PAIRS) {
      const longest = Math.max(
        americanToDecimal(a.priceAmerican),
        americanToDecimal(b.priceAmerican),
      );
      expect(correlatedDecimalOdds([a, b])).toBeGreaterThanOrEqual(
        longest * 0.999,
      );
    }
  });

  it('pays more than plain when the legs pull apart, less when together', () => {
    for (const [a, b] of PAIRS) {
      const rho = legCorrelation(a, b);
      const odds = correlatedDecimalOdds([a, b]);
      if (rho > 0.01) expect(odds).toBeLessThan(plain([a, b]));
      else if (rho < -0.01) expect(odds).toBeGreaterThan(plain([a, b]));
      else expect(odds).toBeCloseTo(plain([a, b]), 1);
    }
  });

  it('pays more as the legs pull further apart', () => {
    const at = (rho: number) =>
      // Two coin flips at a given correlation, via the exact formula.
      1 / (0.25 + Math.asin(rho) / (2 * Math.PI));
    const pairs = PAIRS.map(([a, b]) => ({
      rho: legCorrelation(a, b),
      evenOdds: correlatedDecimalOdds([
        { ...a, priceAmerican: 100 },
        { ...b, priceAmerican: 100 },
      ]),
    }));
    // At exactly -1 or +1 the pair is both sides of one bet, which the slip
    // refuses; the copula shrinks such a matrix rather than divide by zero.
    for (const { rho, evenOdds } of pairs.filter(p => Math.abs(p.rho) < 0.99)) {
      expect(evenOdds).toBeCloseTo(at(rho), 1);
    }
  });

  it('prices a full fifteen-leg parlay from one game', () => {
    // One side of each bet, as the slip allows, up to MAX_LEGS.
    const oneSide = EVERY_LEG.filter(
      l =>
        l.selection !== 'Under' &&
        l.selection !== PHI &&
        l.market !== 'player_reception_yds_alternate' &&
        l.market !== 'spreads',
    );
    oneSide.push(
      leg('player_pass_yds', 'Over', -110, 'Jalen Hurts', PHI),
      leg('player_reception_yds', 'Over', -110, 'A.J. Brown', PHI),
    );
    expect(oneSide).toHaveLength(MAX_LEGS);
    const odds = correlatedDecimalOdds(oneSide);
    expect(Number.isFinite(odds)).toBe(true);
    expect(odds).toBeGreaterThan(1);
    expect(odds).toBe(correlatedDecimalOdds(oneSide));
  });
});
