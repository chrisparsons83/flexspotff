import {
  type CorrelatedLeg,
  correlatedDecimalOdds,
  hasSameGameLegs,
  legCorrelation,
  mvnCdf,
  normalCdf,
  normalQuantile,
} from './correlation';
import { americanToDecimal, decimalToAmerican } from './odds';
import { describe, expect, it } from 'vitest';

/** Unrelated legs: every leg's decimal odds multiplied together. */
const parlayDecimalOdds = (prices: number[]) =>
  prices.reduce((odds, price) => odds * americanToDecimal(price), 1);

const DAL = 'Dallas Cowboys';
const TB = 'Tampa Bay Buccaneers';

const leg = (over: Partial<CorrelatedLeg>): CorrelatedLeg => ({
  priceAmerican: -110,
  gameId: 'game-DAL',
  ...over,
});
const passYds = leg({
  market: 'player_pass_yds',
  selection: 'Over',
  playerName: 'Dak Prescott',
  playerTeam: DAL,
});
const lambYds = leg({
  market: 'player_reception_yds',
  selection: 'Over',
  playerName: 'CeeDee Lamb',
  playerTeam: DAL,
});
const over = leg({ market: 'totals', selection: 'Over' });
const under = leg({ market: 'totals', selection: 'Under' });

describe('the normal distribution', () => {
  it('matches known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 6);
    expect(normalCdf(-3)).toBeCloseTo(0.0013499, 6);
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 5);
    expect(normalQuantile(0.001)).toBeCloseTo(-3.090232, 5);
  });
});

describe('mvnCdf', () => {
  it('matches the exact two-leg answer', () => {
    // P(X <= 0, Y <= 0) = 1/4 + asin(rho) / (2 pi)
    for (const rho of [-0.5, 0, 0.3, 0.55, 0.9]) {
      expect(
        mvnCdf(
          [0, 0],
          [
            [1, rho],
            [rho, 1],
          ],
        ),
      ).toBeCloseTo(0.25 + Math.asin(rho) / (2 * Math.PI), 4);
    }
  });

  it('matches the exact three-leg answer', () => {
    // Equal correlations: 1/8 + 3 asin(rho) / (4 pi)
    const rho = 0.4;
    const corr = [
      [1, rho, rho],
      [rho, 1, rho],
      [rho, rho, 1],
    ];
    expect(mvnCdf([0, 0, 0], corr)).toBeCloseTo(
      1 / 8 + (3 * Math.asin(rho)) / (4 * Math.PI),
      3,
    );
  });
});

describe('correlatedDecimalOdds', () => {
  it('is the plain parlay product when every leg is from a different game', () => {
    const legs = [
      leg({ gameId: 'a' }),
      leg({ gameId: 'b', priceAmerican: 150 }),
      leg({ gameId: 'c', priceAmerican: -300 }),
    ];
    expect(correlatedDecimalOdds(legs)).toBeCloseTo(
      parlayDecimalOdds([-110, 150, -300]),
      6,
    );
    expect(hasSameGameLegs(legs)).toBe(false);
  });

  it('pays less for a QB and his top receiver than the plain product', () => {
    const plain = parlayDecimalOdds([-110, -110]);
    const stacked = correlatedDecimalOdds([passYds, lambYds]);
    expect(stacked).toBeLessThan(plain);
    // Two -110 legs at +0.55: about +180 rather than +264.
    const p = 110 / 210;
    const exact = 0.25 + Math.asin(0.55) / (2 * Math.PI); // at p = 1/2
    expect(1 / stacked).toBeGreaterThan(p * p);
    expect(1 / stacked).toBeGreaterThan(exact * (p / 0.5) ** 2 * 0.9);
    expect(decimalToAmerican(stacked)).toBeGreaterThan(160);
    expect(decimalToAmerican(stacked)).toBeLessThan(200);
    expect(hasSameGameLegs([passYds, lambYds])).toBe(true);
  });

  it('pays more when the legs pull against each other', () => {
    const plain = parlayDecimalOdds([-110, -110]);
    expect(correlatedDecimalOdds([passYds, under])).toBeGreaterThan(plain);
    expect(correlatedDecimalOdds([passYds, over])).toBeLessThan(plain);
  });

  it('pays more for a first scorer with the game under, as in Houston at Pittsburgh', () => {
    const game = { gameId: 'hou-pit' };
    const legs = [
      {
        ...game,
        priceAmerican: 150,
        market: 'h2h',
        selection: 'Houston Texans',
      },
      {
        ...game,
        priceAmerican: 650,
        market: 'player_1st_td',
        selection: 'Yes',
        playerName: 'Christian Kirk',
        playerTeam: 'Houston Texans',
      },
      { ...game, priceAmerican: -110, market: 'totals', selection: 'Under' },
    ];
    const plain = 2.5 * 7.5 * (1 + 100 / 110);
    expect(correlatedDecimalOdds(legs)).toBeGreaterThan(plain);
  });

  it('gives the same answer every time, so the slip and the server agree', () => {
    const legs = [passYds, lambYds, over, leg({ gameId: 'other' })];
    expect(correlatedDecimalOdds(legs)).toBe(correlatedDecimalOdds(legs));
  });

  it('copes with fifteen legs from one game', () => {
    const legs = Array.from({ length: 15 }, (_, i) =>
      leg({
        market: 'player_reception_yds',
        selection: 'Over',
        playerName: `Receiver ${i}`,
        playerTeam: i % 2 ? DAL : TB,
      }),
    );
    const odds = correlatedDecimalOdds(legs);
    expect(Number.isFinite(odds)).toBe(true);
    expect(odds).toBeGreaterThan(1);
  });
});

describe('legCorrelation', () => {
  it('signs by the side picked', () => {
    expect(legCorrelation(passYds, over)).toBeCloseTo(0.43);
    expect(legCorrelation(passYds, under)).toBeCloseTo(-0.43);
  });

  it('ties a team’s moneyline to its spread', () => {
    const ml = leg({ market: 'h2h', selection: DAL });
    const spread = leg({ market: 'spreads', selection: DAL });
    expect(legCorrelation(ml, spread)).toBeCloseTo(0.9);
  });

  it('runs a player with his own team and against the other', () => {
    const rush = leg({
      market: 'player_rush_yds',
      selection: 'Over',
      playerName: 'Rico Dowdle',
      playerTeam: DAL,
    });
    expect(legCorrelation(rush, leg({ market: 'h2h', selection: DAL }))).toBe(
      0.25,
    );
    expect(legCorrelation(rush, leg({ market: 'h2h', selection: TB }))).toBe(
      -0.25,
    );
  });

  it('assumes little about players whose teams are unknown', () => {
    expect(
      legCorrelation(
        { ...passYds, playerTeam: null },
        { ...lambYds, playerTeam: null },
      ),
    ).toBe(0.05);
  });
});
