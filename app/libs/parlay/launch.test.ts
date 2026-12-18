import {
  PLAYOFF_GAMES,
  parlayAutomationCovers,
  parlayBoards,
  parlayWeekRuns,
} from './launch';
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

  it('runs the regular season alone from 2027, but week 18, as the other side games', () => {
    for (const year of [2027, 2028]) {
      for (let week = 1; week <= 17; week++) {
        expect(parlayAutomationCovers(year, week)).toBe(true);
      }
      for (const week of [18, 19, 20, 21, 22]) {
        expect(parlayAutomationCovers(year, week)).toBe(false);
      }
    }
  });

  it('never runs after the Super Bowl or before the launch season', () => {
    expect(parlayAutomationCovers(2026, 23)).toBe(false);
    expect(parlayAutomationCovers(2025, 19)).toBe(false);
  });

  it('knows each round’s size', () => {
    expect(Object.values(PLAYOFF_GAMES)).toEqual([6, 4, 2, 1]);
  });
});

describe('parlayBoards', () => {
  it('has none before launch, the playoffs in 2026 and the regular season from 2027', () => {
    expect(parlayBoards(2025)).toEqual([]);
    expect(parlayBoards(2026)).toEqual(['playoffs']);
    expect(parlayBoards(2027)).toEqual(['regular']);
    expect(parlayBoards(2028)).toEqual(['regular']);
  });
});

describe('parlayWeekRuns', () => {
  it('knows which weeks belong to a board the season has', () => {
    expect(parlayWeekRuns(2026, 18)).toBe(false);
    expect(parlayWeekRuns(2026, 19)).toBe(true);
    // Week 18 is an admin's to open, but it is still the regular season.
    expect(parlayWeekRuns(2027, 18)).toBe(true);
    expect(parlayWeekRuns(2027, 19)).toBe(false);
  });
});
