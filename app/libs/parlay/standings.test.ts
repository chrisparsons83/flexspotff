import { hitLeaderboard, phaseOf, weekLabel } from './standings';
import { describe, expect, it } from 'vitest';

const hit = (
  parlayId: string,
  userId: string,
  decimalOdds: number,
  weekNumber = 1,
) => ({ parlayId, userId, decimalOdds, weekNumber, legs: 3 });

describe('hitLeaderboard', () => {
  it('ranks each hit by its odds, so one member can hold several places', () => {
    const rows = hitLeaderboard([
      hit('p1', 'ann', 6.96),
      hit('p2', 'bob', 41),
      hit('p3', 'ann', 126),
      hit('p4', 'ann', 13.5),
    ]);

    expect(rows.map(row => [row.rank, row.userId, row.americanOdds])).toEqual([
      [1, 'ann', 12500],
      [2, 'bob', 4000],
      [3, 'ann', 1250],
      [4, 'ann', 596],
    ]);
  });

  it('lets one long hit outrank many short ones', () => {
    const shorts = Array.from({ length: 10 }, (_, i) =>
      hit(`s${i}`, 'steady', 3.64),
    );
    const [top] = hitLeaderboard([...shorts, hit('long', 'lucky', 30)]);
    expect(top.userId).toBe('lucky');
  });

  it('shares a rank at the same odds, earlier week first', () => {
    const rows = hitLeaderboard([
      hit('late', 'bob', 13.5, 9),
      hit('early', 'ann', 13.5, 2),
      hit('short', 'cat', 3.64, 1),
    ]);
    expect(rows.map(row => [row.rank, row.parlayId])).toEqual([
      [1, 'early'],
      [1, 'late'],
      [3, 'short'],
    ]);
  });
});

describe('phases', () => {
  it('puts weeks 19 to 22 in the playoffs, named by round', () => {
    expect(phaseOf(18)).toBe('regular');
    expect(phaseOf(19)).toBe('playoffs');
    expect(weekLabel(6)).toBe('Week 6');
    expect(weekLabel(19)).toBe('Wild Card');
    expect(weekLabel(22)).toBe('Super Bowl');
  });
});
