import {
  hitLeaderboard,
  parlaySeasonOver,
  phaseOf,
  weekLabel,
} from './standings';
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

describe('parlaySeasonOver', () => {
  const week = (weekNumber: number, isWeekScored = true, isOpen = true) => ({
    weekNumber,
    isOpen,
    isWeekScored,
  });
  const weeks = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => week(from + i));

  it('keeps a regular season going until week 17 is scored', () => {
    expect(parlaySeasonOver(['regular'], weeks(1, 4))).toBe(false);
    expect(parlaySeasonOver(['regular'], weeks(1, 16))).toBe(false);
    expect(parlaySeasonOver(['regular'], weeks(1, 17))).toBe(true);
  });

  it('is not over while an open week waits to be scored', () => {
    expect(
      parlaySeasonOver(['regular'], [...weeks(1, 16), week(17, false)]),
    ).toBe(false);
    expect(
      parlaySeasonOver(['regular'], [week(3, false), ...weeks(4, 17)]),
    ).toBe(false);
  });

  it('ignores a week that never opened', () => {
    expect(
      parlaySeasonOver(['regular'], [...weeks(1, 17), week(5, false, false)]),
    ).toBe(true);
  });

  it('ends a playoffs season with the Super Bowl, not the Wild Card', () => {
    expect(parlaySeasonOver(['playoffs'], weeks(19, 19))).toBe(false);
    expect(parlaySeasonOver(['playoffs'], weeks(19, 21))).toBe(false);
    expect(
      parlaySeasonOver(['playoffs'], [...weeks(19, 21), week(22, false)]),
    ).toBe(false);
    expect(parlaySeasonOver(['playoffs'], weeks(19, 22))).toBe(true);
  });

  it('ends a season with both boards on its last one', () => {
    expect(parlaySeasonOver(['regular', 'playoffs'], weeks(1, 17))).toBe(false);
    expect(
      parlaySeasonOver(
        ['regular', 'playoffs'],
        [...weeks(1, 17), ...weeks(19, 22)],
      ),
    ).toBe(true);
  });

  it('is not over with no open weeks, or no boards', () => {
    expect(parlaySeasonOver(['regular'], [])).toBe(false);
    expect(parlaySeasonOver(['regular'], [week(17, true, false)])).toBe(false);
    expect(parlaySeasonOver([], weeks(1, 17))).toBe(false);
  });
});
