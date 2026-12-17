import { hitLeaderboard, phaseOf, weekLabel } from './standings';
import { describe, expect, it } from 'vitest';

const hit = (
  parlayId: string,
  userId: string,
  decimalOdds: number,
  weekNumber = 1,
  legs = 3,
) => ({ parlayId, userId, decimalOdds, weekNumber, legs });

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

  it('puts more legs first at the same odds', () => {
    const rows = hitLeaderboard([
      hit('short', 'ann', 13.5, 2, 3),
      hit('long', 'bob', 13.5, 9, 5),
    ]);
    expect(rows.map(row => [row.rank, row.parlayId])).toEqual([
      [1, 'long'],
      [2, 'short'],
    ]);
  });

  it('puts the member with more hits first at the same odds and legs', () => {
    const rows = hitLeaderboard([
      hit('once', 'ann', 13.5, 2),
      hit('again', 'bob', 13.5, 9),
      hit('other', 'bob', 3.64, 4),
    ]);
    expect(rows.map(row => [row.rank, row.parlayId])).toEqual([
      [1, 'again'],
      [2, 'once'],
      [3, 'other'],
    ]);
  });

  it('shares a rank when odds, legs and hits are equal, earlier week first', () => {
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
