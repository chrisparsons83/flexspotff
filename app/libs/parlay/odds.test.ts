import { correlatedDecimalOdds } from './correlation';
import {
  americanToDecimal,
  decimalToAmerican,
  formatAmerican,
  formatParlayOdds,
  gradeParlay,
} from './odds';
import { describe, expect, it } from 'vitest';

describe('americanToDecimal', () => {
  it('converts favourites and underdogs', () => {
    expect(americanToDecimal(-110)).toBeCloseTo(1.9091, 4);
    expect(americanToDecimal(150)).toBe(2.5);
    expect(americanToDecimal(100)).toBe(2);
    expect(americanToDecimal(-100)).toBe(2);
  });

  it('refuses prices that do not exist', () => {
    expect(() => americanToDecimal(0)).toThrow(RangeError);
    expect(() => americanToDecimal(-50)).toThrow(RangeError);
  });
});

describe('decimalToAmerican', () => {
  it('round-trips the usual prices', () => {
    for (const price of [-450, -110, 100, 135, 2500]) {
      expect(decimalToAmerican(americanToDecimal(price))).toBe(price);
    }
  });

  it('refuses odds that return less than the stake', () => {
    expect(() => decimalToAmerican(1)).toThrow(RangeError);
  });
});

describe('formatAmerican', () => {
  it('always shows the sign and groups thousands', () => {
    expect(formatAmerican(-110)).toBe('-110');
    expect(formatAmerican(264)).toBe('+264');
    expect(formatAmerican(12500)).toBe('+12,500');
  });

  it('shows nothing for an empty slip', () => {
    expect(formatParlayOdds([])).toBeNull();
    // Unrelated legs pay the standard sportsbook prices.
    expect(
      formatParlayOdds([{ priceAmerican: -110 }, { priceAmerican: -110 }]),
    ).toBe('+264');
    expect(
      formatParlayOdds([
        { priceAmerican: -110 },
        { priceAmerican: -110 },
        { priceAmerican: -110 },
      ]),
    ).toBe('+596');
  });
});

describe('gradeParlay', () => {
  it('hits when every leg wins', () => {
    const graded = gradeParlay([
      { priceAmerican: -110, result: 'WON' },
      { priceAmerican: -110, result: 'WON' },
    ]);
    expect(graded.result).toBe('WON');
    expect(decimalToAmerican(graded.decimalOdds)).toBe(264);
  });

  it('misses on one lost leg, even with others still to play', () => {
    expect(
      gradeParlay([
        { priceAmerican: -110, result: 'LOST' },
        { priceAmerican: 200, result: 'PENDING' },
      ]).result,
    ).toBe('LOST');
  });

  it('drops a pushed leg and pays the rest', () => {
    const graded = gradeParlay([
      { priceAmerican: -110, result: 'PUSH' },
      { priceAmerican: 150, result: 'WON' },
    ]);
    expect(graded.result).toBe('WON');
    expect(graded.decimalOdds).toBe(2.5);
  });

  it('re-prices a same-game parlay without the pushed leg', () => {
    const game = { gameId: 'dal-tb', priceAmerican: -110 };
    const passYds = {
      ...game,
      market: 'player_pass_yds',
      selection: 'Over',
      playerName: 'Dak Prescott',
      playerTeam: 'Dallas Cowboys',
    };
    const lambYds = {
      ...game,
      market: 'player_reception_yds',
      selection: 'Over',
      playerName: 'CeeDee Lamb',
      playerTeam: 'Dallas Cowboys',
    };
    const over = { ...game, market: 'totals', selection: 'Over' };

    const asPicked = correlatedDecimalOdds([passYds, lambYds, over]);
    const graded = gradeParlay([
      { ...passYds, result: 'WON' },
      { ...lambYds, result: 'WON' },
      { ...over, result: 'PUSH' },
    ]);

    expect(graded.result).toBe('WON');
    expect(graded.decimalOdds).toBe(correlatedDecimalOdds([passYds, lambYds]));
    expect(graded.decimalOdds).toBeLessThan(asPicked);
  });

  it('shows the reduced odds while the rest are still to play', () => {
    const graded = gradeParlay([
      { priceAmerican: -110, result: 'PUSH' },
      { priceAmerican: 150, result: 'WON' },
      { priceAmerican: 200, result: 'PENDING' },
    ]);
    expect(graded.result).toBe('PENDING');
    expect(graded.decimalOdds).toBe(2.5 * 3);
  });

  it('misses on a lost leg even when another pushed', () => {
    expect(
      gradeParlay([
        { priceAmerican: -110, result: 'PUSH' },
        { priceAmerican: 150, result: 'LOST' },
        { priceAmerican: 200, result: 'WON' },
      ]).result,
    ).toBe('LOST');
  });

  it('is void when every leg pushed or was voided', () => {
    expect(
      gradeParlay([
        { priceAmerican: -110, result: 'PUSH' },
        { priceAmerican: 150, result: 'VOID' },
      ]),
    ).toEqual({ result: 'VOID', decimalOdds: 1 });
  });

  it('stays pending while a standing leg is still to play', () => {
    expect(
      gradeParlay([
        { priceAmerican: -110, result: 'WON' },
        { priceAmerican: 150, result: 'PENDING' },
      ]).result,
    ).toBe('PENDING');
  });
});
