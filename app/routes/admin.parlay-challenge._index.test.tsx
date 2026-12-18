import { action, loader } from './admin.parlay-challenge._index';
import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CREDITS,
  WEEK6_EVENT_IDS,
  stubOddsApi,
} from '~/libs/parlay/__fixtures__/odds-api-stub';
import { WEEK6_NFL_GAMES } from '~/libs/parlay/__fixtures__/week6';
import * as syncs from '~/libs/syncs.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as parlayLineModel from '~/models/parlayline.server';
import * as parlayWeekModel from '~/models/parlayweek.server';
import * as playerModel from '~/models/players.server';
import * as seasonModel from '~/models/season.server';
import * as auth from '~/services/auth.server';

vi.mock('~/libs/admin-alerts.server', () => ({
  postAdminAlert: vi.fn(),
}));
vi.mock('~/services/auth.server', () => ({
  authenticator: {
    isAuthenticated: vi.fn(),
  },
  requireAdmin: vi.fn(),
}));
vi.mock('~/libs/syncs.server');
vi.mock('~/libs/sleeper/api.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/nflweekgameodds.server');
vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayline.server');
vi.mock('~/models/parlayweek.server');
vi.mock('~/models/players.server');
vi.mock('~/models/season.server');
vi.mock('~/db.server', () => ({
  prisma: {},
}));

const mockAdmin = { id: 'user-admin', discordName: 'Admin' };

const mockWeek = {
  id: 'parlay-week-6',
  createdAt: new Date('2026-10-06'),
  updatedAt: new Date('2026-10-06'),
  year: 2026,
  weekNumber: 6,
  isOpen: false,
  isWeekScored: false,
  autoManaged: true,
  openAlertedAt: null,
  scoreAlertedAt: null,
  openAttempts: 0,
  bracketAlertedAt: null,
  linesFetchedAt: null,
};

const realFetch = globalThis.fetch;
const realSpreadsApiKey = process.env.SPREADS_API_KEY;

const postForm = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);

  return action({
    request: new Request('http://test/admin/parlay-challenge', {
      method: 'POST',
      body,
    }),
    params: {},
    context: {},
  } as ActionFunctionArgs);
};

const weekForm = (action: string) => ({
  _action: action,
  year: '2026',
  weekNumber: '6',
});

/** The action's message; typedjson wraps it in a Response. */
const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

describe('admin.parlay-challenge action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Before Thursday's kickoff, so every game is still to play.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-06T12:00:00Z'));
    process.env.SPREADS_API_KEY = 'test-key';
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue(
      mockAdmin as never,
    );
    vi.mocked(auth.requireAdmin).mockReturnValue(true);
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(new Set());
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(parlayWeekModel.getNewestParlayWeekForYear).mockResolvedValue(
      null,
    );
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      mockWeek,
    );
    vi.mocked(parlayWeekModel.updateParlayWeek).mockImplementation(
      async week => week,
    );
    vi.mocked(parlayWeekModel.writeParlayWeekLines).mockResolvedValue({
      parlayWeek: mockWeek,
      created: 300,
      withdrawn: 2,
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue(
      WEEK6_NFL_GAMES as never,
    );
    vi.mocked(parlayLineModel.getParlayLineCoverage).mockResolvedValue([]);
    vi.mocked(playerModel.getPlayersOnNflTeams).mockResolvedValue([]);
    vi.mocked(syncs.syncNflGameWeek).mockResolvedValue({
      listedGameIds: new Set(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    if (realSpreadsApiKey === undefined) delete process.env.SPREADS_API_KEY;
    else process.env.SPREADS_API_KEY = realSpreadsApiKey;
  });

  it('creates the week picked, closed and no longer auto-managed', async () => {
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      null,
    );

    const response = await postForm({
      _action: 'createNewWeek',
      newWeekNumber: '19',
    });

    expect(await messageOf(response)).toBe('Wild Card has been created');
    expect(parlayWeekModel.createParlayWeek).toHaveBeenCalledWith({
      year: 2026,
      weekNumber: 19,
      isOpen: false,
      isWeekScored: false,
      autoManaged: false,
      openAlertedAt: null,
      scoreAlertedAt: null,
      openAttempts: 0,
      bracketAlertedAt: null,
    });
  });

  it('will not create a week twice, or one after the Super Bowl', async () => {
    expect(
      await messageOf(
        await postForm({ _action: 'createNewWeek', newWeekNumber: '19' }),
      ),
    ).toBe('Wild Card already exists.');
    expect(
      await messageOf(
        await postForm({ _action: 'createNewWeek', newWeekNumber: '23' }),
      ),
    ).toBe('Pick a week from 1 to the Super Bowl.');
    expect(parlayWeekModel.createParlayWeek).not.toHaveBeenCalled();
  });

  it('will not create a playoff week from 2027, or a week 18, but will create week 17', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2027,
    } as never);
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      null,
    );

    expect(
      await messageOf(
        await postForm({ _action: 'createNewWeek', newWeekNumber: '19' }),
      ),
    ).toBe(
      'The 2027 Parlay Challenge has no playoffs, so Wild Card cannot be created.',
    );
    expect(
      await messageOf(
        await postForm({ _action: 'createNewWeek', newWeekNumber: '18' }),
      ),
    ).toBe('The game has no Week 18.');
    expect(parlayWeekModel.createParlayWeek).not.toHaveBeenCalled();

    expect(
      await messageOf(
        await postForm({ _action: 'createNewWeek', newWeekNumber: '17' }),
      ),
    ).toBe('Week 17 has been created');
    expect(parlayWeekModel.createParlayWeek).toHaveBeenCalledTimes(1);
    expect(parlayWeekModel.createParlayWeek).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2027, weekNumber: 17 }),
    );
  });

  it('will not create a 2026 regular season week', async () => {
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      null,
    );

    const response = await postForm({
      _action: 'createNewWeek',
      newWeekNumber: '17',
    });

    expect(await messageOf(response)).toBe(
      'The 2026 Parlay Challenge has no regular season, so Week 17 cannot be created.',
    );
    expect(parlayWeekModel.createParlayWeek).not.toHaveBeenCalled();
  });

  it('will not create a week whose games have all kicked off', async () => {
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      null,
    );
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(
      new Set([19]),
    );

    const response = await postForm({
      _action: 'createNewWeek',
      newWeekNumber: '19',
    });

    expect(await messageOf(response)).toBe(
      'Every Wild Card game has kicked off, so there is nothing left to bet on.',
    );
    expect(parlayWeekModel.createParlayWeek).not.toHaveBeenCalled();
  });

  it('says a played week has nothing to fetch, spending and writing nothing', async () => {
    vi.setSystemTime(new Date('2026-12-15T23:00:00Z'));
    const api = stubOddsApi();

    expect(await messageOf(await postForm(weekForm('updateLines')))).toBe(
      'Lines could not be fetched: Every game this week has kicked off, so there is nothing left to bet on.',
    );
    expect(api.fetchMock).not.toHaveBeenCalled();
    expect(parlayWeekModel.writeParlayWeekLines).not.toHaveBeenCalled();
  });

  it('syncs the schedule from Sleeper, and spends nothing when it has no games', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy;
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([]);
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue({
      ...mockWeek,
      weekNumber: 19,
    });

    const response = await postForm({
      _action: 'updateLines',
      year: '2026',
      weekNumber: '19',
    });

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [19]);
    expect(await messageOf(response)).toBe(
      'Sleeper has no games for Wild Card yet, so no lines were fetched.',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(parlayWeekModel.writeParlayWeekLines).not.toHaveBeenCalled();
  });

  it('will not reveal a week to members before it has a board', async () => {
    const response = await postForm(weekForm('publishWeek'));

    expect(await messageOf(response)).toBe(
      'Fetch lines before opening the week.',
    );
    expect(parlayWeekModel.updateParlayWeek).not.toHaveBeenCalled();
  });

  it('reveals the week to members, taking it from the automation', async () => {
    vi.mocked(parlayLineModel.getParlayLineCoverage).mockResolvedValue([
      { nflGameId: 'game-DAL', market: 'spreads' },
    ]);

    const response = await postForm(weekForm('publishWeek'));

    expect(await messageOf(response)).toBe('Week has been published');
    expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith({
      ...mockWeek,
      isOpen: true,
      autoManaged: false,
    });
  });

  it('says why props could not be fetched, and takes the week from the automation', async () => {
    stubOddsApi({ failProps: WEEK6_EVENT_IDS });

    const response = await postForm(weekForm('updateLines'));

    expect(await messageOf(response)).toBe(
      `300 lines added, 2 withdrawn (${CREDITS.gameOdds} Odds API credits spent, 480 left). Props could not be fetched for ${WEEK6_EVENT_IDS.length} games: The Odds API returned 422: nope`,
    );
    expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith({
      ...mockWeek,
      autoManaged: false,
    });
  });

  it('re-prices every game still to play, props included', async () => {
    const api = stubOddsApi();
    vi.mocked(parlayLineModel.getParlayLineCoverage).mockResolvedValue(
      WEEK6_NFL_GAMES.map(game => ({
        nflGameId: game.id,
        market: 'player_anytime_td',
      })),
    );

    const response = await postForm(weekForm('updateLines'));

    expect(api.propCalls()).toHaveLength(WEEK6_EVENT_IDS.length);
    expect(await messageOf(response)).toContain(
      `${
        CREDITS.gameOdds + CREDITS.props * WEEK6_EVENT_IDS.length
      } Odds API credits spent`,
    );
  });

  it('skips games that have kicked off, so an update spends nothing on them', async () => {
    // Thursday night's game is under way.
    vi.setSystemTime(new Date('2026-10-09T01:00:00Z'));
    const api = stubOddsApi();

    await postForm(weekForm('updateLines'));

    const [, lines, scope] = vi.mocked(parlayWeekModel.writeParlayWeekLines)
      .mock.calls[0];
    expect(lines.some(line => line.nflGameId === 'game-DAL')).toBe(false);
    expect(scope.gameLines).not.toContain('game-DAL');
    expect(
      api.propCalls().some(url => url.pathname.includes(WEEK6_EVENT_IDS[0])),
    ).toBe(false);
  });

  it('says so, and writes nothing, when the key is missing', async () => {
    const api = stubOddsApi();
    delete process.env.SPREADS_API_KEY;

    const response = await postForm(weekForm('updateLines'));

    expect(await messageOf(response)).toBe(
      'Lines could not be fetched: SPREADS_API_KEY is missing.',
    );
    expect(api.fetchMock).not.toHaveBeenCalled();
    expect(parlayWeekModel.writeParlayWeekLines).not.toHaveBeenCalled();
  });

  it('hands an incomplete week to the admin when they press Score', async () => {
    const response = await postForm(weekForm('scoreWeek'));

    expect(await messageOf(response)).toBe(
      'Not all games have been completed, scoring cannot proceed',
    );
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [6], {
      removeStaleGames: true,
    });
    expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith({
      ...mockWeek,
      autoManaged: false,
    });
  });
});

describe('admin.parlay-challenge week picker', () => {
  const weekRow = (weekNumber: number) => ({ ...mockWeek, weekNumber });
  const picker = async (weeks: number[], kickedOff: number[] = []) => {
    vi.mocked(nflGameModel.getKickedOffNflWeeks).mockResolvedValue(
      new Set(kickedOff),
    );
    vi.mocked(nflGameModel.getUpcomingNflGameCounts).mockResolvedValue(
      new Map(),
    );
    vi.mocked(parlayWeekModel.getParlayWeeksByYear).mockResolvedValue(
      weeks.map(weekRow),
    );
    vi.mocked(parlayWeekModel.getNewestParlayWeekForYear).mockResolvedValue(
      weeks.length ? weekRow(Math.max(...weeks)) : null,
    );
    const response = await loader({
      request: new Request('http://test/admin/parlay-challenge'),
      params: {},
      context: {},
    } as LoaderFunctionArgs);
    return (await response.json()) as { newWeeks: number[]; nextWeek: number };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue(
      mockAdmin as never,
    );
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
  });

  it('offers only the playoffs in 2026', async () => {
    const { newWeeks, nextWeek } = await picker([]);

    expect(newWeeks).toEqual([19, 20, 21, 22]);
    expect(nextWeek).toBe(19);
  });

  it('offers only weeks with a game still to play, starting at the first', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2027,
    } as never);
    const played = Array.from({ length: 14 }, (_, i) => i + 1);
    const { newWeeks, nextWeek } = await picker([], played);

    expect(newWeeks).toEqual([15, 16, 17]);
    expect(nextWeek).toBe(15);
  });

  it('has nothing left to make once the 2027 regular season is played', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2027,
    } as never);
    const played = Array.from({ length: 18 }, (_, i) => i + 1);
    const { newWeeks, nextWeek } = await picker([], played);

    expect(newWeeks).toEqual([]);
    expect(nextWeek).toBeNull();
  });

  it('offers no week 18 once 2027 week 17 is made', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2027,
    } as never);
    const played = Array.from({ length: 16 }, (_, i) => i + 1);
    const { newWeeks, nextWeek } = await picker([17], played);

    expect(newWeeks).toEqual([]);
    expect(nextWeek).toBeNull();
  });

  it('offers the week after the newest, and only weeks not made', async () => {
    const { newWeeks, nextWeek } = await picker([19, 20]);

    expect(nextWeek).toBe(21);
    expect(newWeeks).not.toContain(19);
    expect(newWeeks).not.toContain(20);
    expect(newWeeks.at(-1)).toBe(22);
  });

  it('falls back to a week still to make once the Super Bowl exists', async () => {
    const { newWeeks, nextWeek } = await picker([19, 20, 22]);

    expect(newWeeks).toContain(21);
    expect(newWeeks).toContain(nextWeek);
  });
});
