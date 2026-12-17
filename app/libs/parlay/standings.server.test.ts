import {
  boardParam,
  currentParlayPhase,
  parlayBoard,
} from './standings.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as nflGameModel from '~/models/nflgame.server';
import * as parlayModel from '~/models/parlay.server';
import * as parlayWeekModel from '~/models/parlayweek.server';

vi.mock('~/models/nflgame.server');
vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayweek.server');

const week = (weekNumber: number) => ({ weekNumber } as never);

describe('currentParlayPhase', () => {
  beforeEach(() => {
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(new Set());
    vi.mocked(parlayWeekModel.getNewestParlayWeekForYear).mockResolvedValue(
      week(15),
    );
  });

  it('shows the regular season while it is being played', async () => {
    expect(await currentParlayPhase(2027)).toBe('regular');
  });

  it('shows the playoffs once every regular-season game has kicked off', async () => {
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(
      new Set(Array.from({ length: 18 }, (_, i) => i + 1)),
    );
    expect(await currentParlayPhase(2027)).toBe('playoffs');
  });

  it('always shows the playoffs for 2026, which has no other board', async () => {
    expect(await currentParlayPhase(2026)).toBe('playoffs');
  });
});

describe('choosing a board', () => {
  const at = (query: string) =>
    new Request(`http://x/games/parlay-challenge/standings/2027${query}`);

  it('reads the board asked for, and ignores anything else', () => {
    expect(boardParam(at('?board=playoffs'))).toBe('playoffs');
    expect(boardParam(at('?board=regular'))).toBe('regular');
    expect(boardParam(at('?board=wildcard'))).toBeUndefined();
    expect(boardParam(at(''))).toBeUndefined();
  });

  it('shows only the asked board’s hits', async () => {
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(new Set());
    vi.mocked(parlayWeekModel.getNewestParlayWeekForYear).mockResolvedValue(
      week(15),
    );
    vi.mocked(parlayWeekModel.getParlayWeeksByYear).mockResolvedValue([]);
    vi.mocked(parlayModel.getParlayYears).mockResolvedValue([2027]);
    const hit = (id: string, weekNumber: number) => ({
      id,
      userId: 'u1',
      decimalOdds: 5,
      parlayWeek: { weekNumber },
      _count: { legs: 3 },
      user: { discordName: 'Member' },
    });
    vi.mocked(parlayModel.getHitParlaysByYear).mockResolvedValue([
      hit('regular-hit', 12),
      hit('wild-card-hit', 19),
    ] as never);

    const ids = (board: Awaited<ReturnType<typeof parlayBoard>>) =>
      board.rows.map(row => row.parlayId);
    // With no choice the season's own board, here the regular season.
    expect(ids(await parlayBoard(2027))).toEqual(['regular-hit']);
    expect(ids(await parlayBoard(2027, 'playoffs'))).toEqual(['wild-card-hit']);
    expect((await parlayBoard(2027, 'playoffs')).phase).toBe('playoffs');
    // 2026 has no regular season board to ask for.
    const launch = await parlayBoard(2026, 'regular');
    expect(launch).toMatchObject({ phase: 'playoffs', boards: ['playoffs'] });
    expect(ids(launch)).toEqual(['wild-card-hit']);
  });
});
