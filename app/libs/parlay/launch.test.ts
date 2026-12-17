import { PLAYOFF_GAMES, parlayAutomationCovers, parlayBoards } from './launch';
import { describe, expect, it } from 'vitest';

describe('parlayAutomationCovers', () => {
  it('leaves the 2026 regular season to an admin', () => {
    for (let week = 1; week <= 18; week++) {
      expect(parlayAutomationCovers(2026, week)).toBe(false);
    }
  });

  it('runs the 2026 playoffs, Wild Card to the Super Bowl', () => {
    for (const week of [19, 20, 21, 22]) {
      expect(parlayAutomationCovers(2026, week)).toBe(true);
    }
  });

  it('runs every week from 2027 but week 18, as the other side games', () => {
    for (let week = 1; week <= 17; week++) {
      expect(parlayAutomationCovers(2027, week)).toBe(true);
    }
    expect(parlayAutomationCovers(2027, 18)).toBe(false);
    for (const week of [19, 20, 21, 22]) {
      expect(parlayAutomationCovers(2027, week)).toBe(true);
    }
  });

  it('never runs after the Super Bowl or before the launch season', () => {
    expect(parlayAutomationCovers(2027, 23)).toBe(false);
    expect(parlayAutomationCovers(2025, 19)).toBe(false);
  });

  it('knows each round’s size', () => {
    expect(Object.values(PLAYOFF_GAMES)).toEqual([6, 4, 2, 1]);
  });
});

describe('parlayBoards', () => {
  it('has none before launch, the playoffs in 2026 and both from 2027', () => {
    expect(parlayBoards(2025)).toEqual([]);
    expect(parlayBoards(2026)).toEqual(['playoffs']);
    expect(parlayBoards(2027)).toEqual(['regular', 'playoffs']);
  });
});
