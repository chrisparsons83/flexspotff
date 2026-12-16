import {
  parlayChallengeOpener,
  playoffBracketDueAt,
} from './parlay-opening.server';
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

describe('playoffBracketDueAt', () => {
  it('is 8am Eastern on the Wednesday after the round before', () => {
    // Week 18 ends Sunday 10 January 2027, 4:25pm Eastern.
    expect(playoffBracketDueAt(new Date('2027-01-10T21:25:00Z'))).toEqual(
      new Date('2027-01-13T13:00:00Z'),
    );
    // The Wild Card ends on Monday night, 8:15pm Eastern on the 18th; the
    // alert waits for Wednesday all the same.
    expect(playoffBracketDueAt(new Date('2027-01-19T01:15:00Z'))).toEqual(
      new Date('2027-01-20T13:00:00Z'),
    );
  });

  it('keeps 8am in daylight time too', () => {
    // Thursday 1 October 2026, 1pm EDT.
    expect(playoffBracketDueAt(new Date('2026-10-01T17:00:00Z'))).toEqual(
      new Date('2026-10-07T12:00:00Z'),
    );
  });
});
