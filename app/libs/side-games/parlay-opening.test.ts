import { parlayChallengeOpener } from './parlay-opening.server';
import { describe, expect, it, vi } from 'vitest';
import * as nflGameModel from '~/models/nflgame.server';
import * as parlayWeekModel from '~/models/parlayweek.server';

vi.mock('~/models/nflgame.server');
vi.mock('~/models/parlayweek.server');

describe('parlayChallengeOpener before launch', () => {
  it('leaves the 2026 regular season alone, so the game starts in the playoffs', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    // Tuesday 15 December 2026, 9am Eastern: week 16 would be due.
    const now = new Date('2026-12-15T14:00:00Z');
    const firstGame = new Date('2026-12-18T01:15:00Z');

    for (const week of [16, 17]) {
      expect(
        await parlayChallengeOpener.openWeek(2026, week, firstGame, now),
      ).toEqual({ status: 'skipped' });
    }

    expect(parlayWeekModel.getParlayWeekByYearAndWeek).not.toHaveBeenCalled();
    expect(
      parlayWeekModel.createClosedParlayWeekWithLines,
    ).not.toHaveBeenCalled();
    expect(nflGameModel.getWeekNflGames).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
