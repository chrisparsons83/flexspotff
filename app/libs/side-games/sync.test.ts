import { syncSideGameWeeks } from './sync.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminAlerts from '~/libs/admin-alerts.server';
import * as playerWeekScores from '~/libs/dfs-survivor/player-week-scores.server';
import {
  CREDITS,
  WEEK6_EVENT_IDS,
  stubOddsApi,
} from '~/libs/parlay/__fixtures__/odds-api-stub';
import { WEEK6_NFL_GAMES, WEEK6_OPENS } from '~/libs/parlay/__fixtures__/week6';
import type * as launch from '~/libs/parlay/launch';
import * as sleeper from '~/libs/sleeper/api.server';
import * as syncs from '~/libs/syncs.server';
import * as dfsEntryModel from '~/models/dfssurvivoruserentry.server';
import * as dfsWeekModel from '~/models/dfssurvivorweek.server';
import * as locksGameModel from '~/models/locksgame.server';
import * as locksPickModel from '~/models/locksgamepicks.server';
import * as locksWeekModel from '~/models/locksweek.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as parlayModel from '~/models/parlay.server';
import * as parlayLineModel from '~/models/parlayline.server';
import * as parlayWeekModel from '~/models/parlayweek.server';
import * as playerModel from '~/models/players.server';
import * as poolGameModel from '~/models/poolgame.server';
import * as poolGamePickModel from '~/models/poolgamepicks.server';
import * as poolWeekModel from '~/models/poolweek.server';
import * as poolWeekMissedModel from '~/models/poolweekmissed.server';
import * as qbWeekModel from '~/models/qbstreamingweek.server';
import * as qbOptionModel from '~/models/qbstreamingweekoption.server';
import * as seasonModel from '~/models/season.server';

vi.mock('~/libs/admin-alerts.server', () => ({
  postAdminAlert: vi.fn(),
}));
// The opening tests run in the 2026 regular season, which the real gate leaves
// to an admin: read each of its weeks as the 2027 one, which is automated. The
// playoffs are real in 2026, so they are left as they are.
vi.mock('~/libs/parlay/launch', async () => {
  const actual = await vi.importActual<typeof launch>('~/libs/parlay/launch');
  return {
    ...actual,
    parlayAutomationCovers: (year: number, week: number) =>
      actual.parlayAutomationCovers(week > 18 ? year : year + 1, week),
  };
});
vi.mock('~/libs/dfs-survivor/player-week-scores.server');
vi.mock('~/libs/sleeper/api.server');
vi.mock('~/libs/syncs.server');
vi.mock('~/models/dfssurvivoruserentry.server');
vi.mock('~/models/locksgame.server');
vi.mock('~/models/locksgamepicks.server');
vi.mock('~/models/locksweek.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/nflweekgameodds.server');
vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayline.server');
vi.mock('~/models/parlayweek.server');
vi.mock('~/models/players.server');
vi.mock('~/models/season.server');
vi.mock('~/models/dfssurvivorweek.server');
vi.mock('~/models/poolgame.server');
vi.mock('~/models/poolgamepicks.server');
vi.mock('~/models/poolweek.server');
vi.mock('~/models/poolweekmissed.server');
vi.mock('~/models/qbstreamingweekoption.server');
vi.mock('~/models/qbstreamingweek.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

// Monday 23 November 2026, 7pm Pacific - the last kickoff of NFL week 12.
const now = new Date('2026-11-24T03:00:00Z');
const week = {
  id: 'locks-week-12',
  year: 2026,
  weekNumber: 12,
  isOpen: true,
  isWeekScored: false,
  autoManaged: true,
};
// Both kicked off before Monday night, so a run at `now` has moved on to week
// 13 - which these same games represent, and which the opener therefore skips
// because its first kickoff is in the past.
const poolWeek = {
  id: 'pool-week-12',
  year: 2026,
  weekNumber: 12,
  isOpen: true,
  isWeekScored: false,
  autoManaged: true,
};
const completeGames = [
  {
    id: 'game-1',
    status: 'complete',
    gameStartTime: new Date('2026-11-22T18:00:00Z'),
  },
  {
    id: 'game-2',
    status: 'complete',
    gameStartTime: new Date('2026-11-24T01:15:00Z'),
  },
];
const qbWeek = {
  id: 'qb-week-12',
  year: 2026,
  week: 12,
  isOpen: true,
  isScored: false,
};
const qbOption = {
  id: 'qb-option-1',
  player: { sleeperId: 'sleeper-qb-1' },
};
const dfsWeek = {
  id: 'dfs-week-12',
  year: 2026,
  week: 12,
  isScored: false,
};
const dfsWeekWithEntries = {
  ...dfsWeek,
  entries: [
    {
      id: 'dfs-entry-1',
      player: { sleeperId: 'sleeper-rb-1', position: 'RB' },
    },
  ],
};

// A stored coming week: week 13 kicks off on Sunday 29 November 2026 and so
// opens at 8am EST on Tuesday 24 November: 13:00 UTC.
const tuesdayOpen = new Date('2026-11-24T13:00:00Z');
const week13Games = [
  {
    id: 'week-13-game-1',
    status: 'pre_game',
    gameStartTime: new Date('2026-11-29T18:00:00Z'),
    homeTeam: { name: 'Kansas City Chiefs' },
    awayTeam: { name: 'Buffalo Bills' },
  },
  {
    id: 'week-13-game-2',
    status: 'pre_game',
    gameStartTime: new Date('2026-11-30T01:15:00Z'),
    homeTeam: { name: 'San Francisco 49ers' },
    awayTeam: { name: 'Seattle Seahawks' },
  },
];

// The Odds API answers with one game per matchup; DraftKings carries the line
// for each team, keyed by the team name the pool page pre-fills from.
function oddsFor(
  games: { home: string; away: string }[],
  { draftkings = true } = {},
) {
  return games.map(({ home, away }, index) => ({
    id: `odds-${index}`,
    sport_key: 'americanfootball_nfl',
    sport_title: 'NFL',
    commence_time: '2026-11-29T18:00:00Z',
    home_team: home,
    away_team: away,
    bookmakers: draftkings
      ? [
          {
            key: 'draftkings',
            title: 'DraftKings',
            last_update: '2026-11-24T13:00:00Z',
            markets: [
              {
                key: 'spreads',
                outcomes: [
                  { name: home, price: -110, point: -3.5 },
                  { name: away, price: -110, point: 3.5 },
                ],
              },
            ],
          },
        ]
      : [],
  }));
}

const week13Odds = oddsFor([
  { home: 'Kansas City Chiefs', away: 'Buffalo Bills' },
  { home: 'San Francisco 49ers', away: 'Seattle Seahawks' },
]);

const realFetch = globalThis.fetch;
const jsonResponse = (body: unknown) => new Response(JSON.stringify(body));
const realSpreadsApiKey = process.env.SPREADS_API_KEY;

function mockOpeningWeek(weekNumber: number, games: unknown[]) {
  vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(weekNumber);
  vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue(games as never);
}

describe('syncSideGameWeeks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SPREADS_API_KEY = 'test-key';
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(week13Odds),
    ) as unknown as typeof fetch;
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(12);
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue(
      completeGames as never,
    );
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue(null);
    vi.mocked(locksWeekModel.createAndOpenLocksWeek).mockResolvedValue(
      {} as never,
    );
    vi.mocked(locksWeekModel.openLocksWeekWithGames).mockResolvedValue(
      {} as never,
    );
    vi.mocked(locksWeekModel.updateLocksWeek).mockResolvedValue({} as never);
    vi.mocked(syncs.syncNflGameWeek).mockResolvedValue({
      listedGameIds: new Set(),
    });
    vi.mocked(locksGameModel.getLocksGamesByYearAndWeek).mockResolvedValue([]);
    // The Locks-opening tests start with the coming pool week already open,
    // so the pool's own opener skips; the pool-opening tests override this.
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 13
          ? ({ ...poolWeek, weekNumber: 13, isOpen: true } as never)
          : null,
    );
    vi.mocked(poolGamePickModel.getPoolGamesPicksByPoolWeek).mockResolvedValue(
      [],
    );
    vi.mocked(poolGamePickModel.getPoolGamePicksWonLoss).mockResolvedValue([]);
    vi.mocked(poolGameModel.getPoolGamesByYearAndWeek).mockResolvedValue([]);
    // A week's stats always hold someone; an empty answer stops scoring.
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({
      'someone-else': { gp: 1 },
    } as never);
    vi.mocked(playerWeekScores.syncPlayerWeekScores).mockResolvedValue(
      {} as never,
    );
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockResolvedValue(
      null,
    );
    vi.mocked(qbOptionModel.getQBStreamingWeekOptionsForSync).mockResolvedValue(
      [],
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockResolvedValue(
      null,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeeksWithEntries).mockResolvedValue(
      [],
    );
    // Every Parlay Challenge week starts scored, so neither of its halves
    // touches the other games' tests; the Parlay tests override this.
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockImplementation(
      async (year, weekNumber) =>
        ({
          id: `parlay-week-${weekNumber}`,
          year,
          weekNumber,
          isOpen: true,
          isWeekScored: true,
          autoManaged: true,
          openAlertedAt: null,
        } as never),
    );
    vi.mocked(adminAlerts.postAdminAlert).mockResolvedValue({
      status: 'posted',
      messages: 1,
    });
  });

  afterEach(() => {
    if (realSpreadsApiKey === undefined) delete process.env.SPREADS_API_KEY;
    else process.env.SPREADS_API_KEY = realSpreadsApiKey;
    globalThis.fetch = realFetch;
  });

  it('does nothing without a current season', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue(null);

    const report = await syncSideGameWeeks(now);

    expect(report.message).toContain('No current season');
    expect(report.scored).toEqual([]);
    expect(report.opened).toEqual([]);
    expect(nflGameModel.getCurrentNflWeek).not.toHaveBeenCalled();
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('leaves a week alone while any of its games is still to play', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue(
      week as never,
    );
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      { id: 'game-1', status: 'complete' },
      { id: 'game-2', status: 'in_game' },
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(locksWeekModel.updateLocksWeek).not.toHaveBeenCalled();
    expect(
      locksPickModel.updateLocksGamePicksWithResults,
    ).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('scores a completed week once and posts one alert', async () => {
    const locksGame = { id: 'locks-game-1' };
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) => (weekNumber === 12 ? (week as never) : null),
    );
    vi.mocked(locksGameModel.getLocksGamesByYearAndWeek).mockResolvedValue([
      locksGame,
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'Locks Challenge', week: 12 }]);
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12], {
      removeStaleGames: false,
    });
    expect(locksPickModel.updateLocksGamePicksWithResults).toHaveBeenCalledWith(
      locksGame,
    );
    expect(locksPickModel.deleteLocksGamePicksNotActive).toHaveBeenCalledWith(
      locksGame,
    );
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'locks-week-12',
        isWeekScored: true,
        autoManaged: true,
      }),
    );
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
    const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
    expect(alert).toContain('Locks Challenge');
    expect(alert).toContain('week 12');
    expect(alert).toContain('has been scored');
  });

  it('does not score the same week twice', async () => {
    let scored = false;
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? ({ ...week, isWeekScored: scored } as never) : null,
    );
    vi.mocked(locksWeekModel.updateLocksWeek).mockImplementation(
      async locksWeek => {
        scored = true;
        return locksWeek as never;
      },
    );

    const first = await syncSideGameWeeks(now);
    const second = await syncSideGameWeeks(now);

    expect(first.scored).toEqual([{ game: 'Locks Challenge', week: 12 }]);
    expect(second.scored).toEqual([]);
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalledTimes(1);
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
  });

  it('leaves a week that is already scored alone', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue({
      ...week,
      isWeekScored: true,
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(locksWeekModel.updateLocksWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('leaves a week an admin owns alone', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue({
      ...week,
      autoManaged: false,
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
    expect(locksWeekModel.openLocksWeekWithGames).not.toHaveBeenCalled();
    expect(locksWeekModel.updateLocksWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('scores week 17 but never week 18', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(18);
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 17 || weekNumber === 18
          ? ({ ...week, weekNumber } as never)
          : null,
    );

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'Locks Challenge', week: 17 }]);
    expect(locksWeekModel.getLocksWeekByYearAndWeek).not.toHaveBeenCalledWith(
      2026,
      18,
    );
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalledTimes(1);
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalledWith(
      expect.objectContaining({ weekNumber: 17 }),
    );
  });

  it('asks only the Parlay Challenge about the playoff rounds, once the regular season is over', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(18);

    await syncSideGameWeeks(now);

    const asked = vi
      .mocked(parlayWeekModel.getParlayWeekByYearAndWeek)
      .mock.calls.map(([, week]) => week);
    expect(asked).toEqual(expect.arrayContaining([19, 20, 21, 22]));
    for (const week of [19, 20, 21, 22]) {
      expect(locksWeekModel.getLocksWeekByYearAndWeek).not.toHaveBeenCalledWith(
        2026,
        week,
      );
    }
  });

  it('never asks about the playoff rounds of a season without them', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2027,
    } as never);
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(18);

    await syncSideGameWeeks(now);

    const asked = vi
      .mocked(parlayWeekModel.getParlayWeekByYearAndWeek)
      .mock.calls.map(([, week]) => week);
    expect(asked.some(week => week > 18)).toBe(false);
  });

  it('leaves the playoff rounds alone during the regular season', async () => {
    await syncSideGameWeeks(now);

    const asked = vi
      .mocked(parlayWeekModel.getParlayWeekByYearAndWeek)
      .mock.calls.map(([, week]) => week);
    expect(asked.some(week => week > 18)).toBe(false);
  });

  it('scores a completed Spread Pool week and alerts the penalty count', async () => {
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (poolWeek as never) : null,
    );
    vi.mocked(poolGamePickModel.getPoolGamesPicksByPoolWeek).mockResolvedValue([
      { userId: 'user-1', amountBet: 25 },
    ] as never);
    vi.mocked(poolGamePickModel.getPoolGamePicksWonLoss).mockResolvedValue([
      { userId: 'user-1' },
      { userId: 'user-2' },
      { userId: 'user-3' },
      { userId: 'user-4' },
    ] as never);
    vi.mocked(poolGameModel.getPoolGamesByYearAndWeek).mockResolvedValue([
      { id: 'pool-game-1' },
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([
      {
        game: 'Spread Pool',
        week: 12,
        detail: '3 missed-week penalties written',
      },
    ]);
    expect(poolGamePickModel.getPoolGamesPicksByPoolWeek).toHaveBeenCalledWith(
      poolWeek,
    );
    expect(poolGamePickModel.getPoolGamePicksWonLoss).toHaveBeenCalledWith(
      2026,
    );
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12], {
      removeStaleGames: false,
    });
    expect(poolWeekMissedModel.createPoolWeekMissed).toHaveBeenCalledTimes(3);
    expect(poolWeekMissedModel.createPoolWeekMissed).toHaveBeenCalledWith(
      'user-2',
      'pool-week-12',
    );
    expect(poolWeekMissedModel.createPoolWeekMissed).toHaveBeenCalledWith(
      'user-3',
      'pool-week-12',
    );
    expect(poolWeekMissedModel.createPoolWeekMissed).toHaveBeenCalledWith(
      'user-4',
      'pool-week-12',
    );
    expect(
      poolGamePickModel.updatePoolGamePicksWithResults,
    ).toHaveBeenCalledWith({ id: 'pool-game-1' });
    expect(poolWeekModel.updatePoolWeek).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'pool-week-12',
        isWeekScored: true,
        autoManaged: true,
      }),
    );
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
    const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
    expect(alert).toContain('Spread Pool');
    expect(alert).toContain('week 12');
    expect(alert).toContain('3 missed-week penalties written');
  });

  it('writes missed-week penalties once, and a repeat run writes nothing new', async () => {
    let scored = false;
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12
          ? ({ ...poolWeek, isWeekScored: scored } as never)
          : null,
    );
    vi.mocked(poolWeekModel.updatePoolWeek).mockImplementation(
      async inPoolWeek => {
        scored = true;
        return inPoolWeek as never;
      },
    );
    vi.mocked(poolGamePickModel.getPoolGamesPicksByPoolWeek).mockResolvedValue([
      { userId: 'user-1', amountBet: 25 },
    ] as never);
    vi.mocked(poolGamePickModel.getPoolGamePicksWonLoss).mockResolvedValue([
      { userId: 'user-1' },
      { userId: 'user-2' },
      { userId: 'user-3' },
    ] as never);

    const first = await syncSideGameWeeks(now);
    const second = await syncSideGameWeeks(now);

    expect(first.scored).toEqual([
      {
        game: 'Spread Pool',
        week: 12,
        detail: '2 missed-week penalties written',
      },
    ]);
    expect(second.scored).toEqual([]);
    expect(poolWeekMissedModel.createPoolWeekMissed).toHaveBeenCalledTimes(2);
    expect(poolWeekModel.updatePoolWeek).toHaveBeenCalledTimes(1);
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
  });

  it('leaves a Spread Pool week an admin owns alone', async () => {
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue({
      ...poolWeek,
      autoManaged: false,
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    // The opener still syncs the coming week, but an admin-owned week is never
    // synced for scoring.
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(
      2026,
      [12],
      expect.anything(),
    );
    expect(poolWeekMissedModel.createPoolWeekMissed).not.toHaveBeenCalled();
    expect(poolWeekModel.updatePoolWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('scores Locks and the Spread Pool in the same run', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) => (weekNumber === 12 ? (week as never) : null),
    );
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (poolWeek as never) : null,
    );

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([
      { game: 'Locks Challenge', week: 12 },
      {
        game: 'Spread Pool',
        week: 12,
        detail: '0 missed-week penalties written',
      },
    ]);
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalled();
    expect(poolWeekModel.updatePoolWeek).toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
  });

  it('scores a completed QB Streaming week and alerts it', async () => {
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (qbWeek as never) : null,
    );
    vi.mocked(qbOptionModel.getQBStreamingWeekOptionsForSync).mockResolvedValue(
      [qbOption] as never,
    );
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({
      'sleeper-qb-1': { pass_yd: 300, pass_td: 2 },
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'QB Streaming', week: 12 }]);
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12], {
      removeStaleGames: false,
    });
    expect(sleeper.getWeeklyStats).toHaveBeenCalledWith(2026, 12, ['QB']);
    expect(qbOptionModel.updateQBStreamingWeekOptionScore).toHaveBeenCalledWith(
      'qb-option-1',
      20,
    );
    expect(qbWeekModel.updateQBStreamingWeek).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'qb-week-12', isScored: true }),
    );
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
    const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
    expect(alert).toContain('QB Streaming');
    expect(alert).toContain('week 12');
    expect(alert).toContain('has been scored');
  });

  it('leaves a QB Streaming week alone while any of its games is still to play', async () => {
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockResolvedValue(
      qbWeek as never,
    );
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-1',
        status: 'complete',
        gameStartTime: new Date('2026-11-22T18:00:00Z'),
      },
      {
        id: 'game-2',
        status: 'in_game',
        gameStartTime: new Date('2026-11-24T01:15:00Z'),
      },
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(
      qbOptionModel.updateQBStreamingWeekOptionScore,
    ).not.toHaveBeenCalled();
    expect(qbWeekModel.updateQBStreamingWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('leaves a closed QB Streaming week alone, because nothing could have been entered', async () => {
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockResolvedValue({
      ...qbWeek,
      isOpen: false,
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(2026, [12], {
      removeStaleGames: false,
    });
    expect(qbWeekModel.updateQBStreamingWeek).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('scores a completed DFS Survivor week and refreshes player scores', async () => {
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (dfsWeek as never) : null,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeeksWithEntries).mockResolvedValue([
      dfsWeekWithEntries,
    ] as never);
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({
      'sleeper-rb-1': { rush_yd: 100, rush_td: 1 },
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'DFS Survivor', week: 12 }]);
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12]);
    expect(dfsEntryModel.updateDfsSurvivorEntryPoints).toHaveBeenCalledWith(
      'dfs-entry-1',
      16,
    );
    expect(dfsWeekModel.updateDfsSurvivorWeekScored).toHaveBeenCalledWith(
      2026,
      12,
      true,
    );
    expect(playerWeekScores.syncPlayerWeekScores).toHaveBeenCalledWith(
      2026,
      12,
    );
    expect(report.warnings).toEqual([]);
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
    const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
    expect(alert).toContain('DFS Survivor');
    expect(alert).toContain('week 12');
    expect(alert).toContain('has been scored');
  });

  it('leaves a DFS Survivor week alone while any of its games is still to play', async () => {
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockResolvedValue(
      dfsWeek as never,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeeksWithEntries).mockResolvedValue([
      dfsWeekWithEntries,
    ] as never);
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-1',
        status: 'complete',
        gameStartTime: new Date('2026-11-22T18:00:00Z'),
      },
      {
        id: 'game-2',
        status: 'in_game',
        gameStartTime: new Date('2026-11-24T01:15:00Z'),
      },
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12]);
    expect(dfsEntryModel.updateDfsSurvivorEntryPoints).not.toHaveBeenCalled();
    expect(dfsWeekModel.updateDfsSurvivorWeekScored).not.toHaveBeenCalled();
    expect(playerWeekScores.syncPlayerWeekScores).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('leaves a DFS Survivor week alone when it has no week rows', async () => {
    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(dfsWeekModel.getDfsSurvivorWeeksWithEntries).not.toHaveBeenCalled();
    expect(sleeper.getWeeklyStats).not.toHaveBeenCalled();
    expect(playerWeekScores.syncPlayerWeekScores).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('leaves an already scored QB Streaming or DFS Survivor week alone', async () => {
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockResolvedValue({
      ...qbWeek,
      isScored: true,
    } as never);
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockResolvedValue({
      ...dfsWeek,
      isScored: true,
    } as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([]);
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(2026, [12], {
      removeStaleGames: false,
    });
    expect(
      qbOptionModel.updateQBStreamingWeekOptionScore,
    ).not.toHaveBeenCalled();
    expect(qbWeekModel.updateQBStreamingWeek).not.toHaveBeenCalled();
    expect(dfsWeekModel.getDfsSurvivorWeeksWithEntries).not.toHaveBeenCalled();
    expect(dfsEntryModel.updateDfsSurvivorEntryPoints).not.toHaveBeenCalled();
    expect(dfsWeekModel.updateDfsSurvivorWeekScored).not.toHaveBeenCalled();
    expect(playerWeekScores.syncPlayerWeekScores).not.toHaveBeenCalled();
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('scores all four side games in one run', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) => (weekNumber === 12 ? (week as never) : null),
    );
    vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (poolWeek as never) : null,
    );
    vi.mocked(qbWeekModel.getQBStreamingWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (qbWeek as never) : null,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (dfsWeek as never) : null,
    );
    vi.mocked(qbOptionModel.getQBStreamingWeekOptionsForSync).mockResolvedValue(
      [qbOption] as never,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeeksWithEntries).mockResolvedValue([
      dfsWeekWithEntries,
    ] as never);

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([
      { game: 'Locks Challenge', week: 12 },
      {
        game: 'Spread Pool',
        week: 12,
        detail: '0 missed-week penalties written',
      },
      { game: 'QB Streaming', week: 12 },
      { game: 'DFS Survivor', week: 12 },
    ]);
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(4);
  });

  it('reports a failed DFS player-score refresh as a warning and keeps the week scored', async () => {
    vi.mocked(dfsWeekModel.getDfsSurvivorWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) =>
        weekNumber === 12 ? (dfsWeek as never) : null,
    );
    vi.mocked(dfsWeekModel.getDfsSurvivorWeeksWithEntries).mockResolvedValue([
      dfsWeekWithEntries,
    ] as never);
    vi.mocked(playerWeekScores.syncPlayerWeekScores).mockRejectedValue(
      new Error('Sleeper is down'),
    );

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'DFS Survivor', week: 12 }]);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([
      'DFS Survivor week 12: Player score refresh failed: Sleeper is down',
    ]);
    expect(dfsWeekModel.updateDfsSurvivorWeekScored).toHaveBeenCalledWith(
      2026,
      12,
      true,
    );
    expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
  });

  it('reports a failed alert without undoing the score', async () => {
    vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
      async (_year, weekNumber) => (weekNumber === 12 ? (week as never) : null),
    );
    vi.mocked(adminAlerts.postAdminAlert).mockRejectedValue(
      new Error('Missing Access'),
    );

    const report = await syncSideGameWeeks(now);

    expect(report.scored).toEqual([{ game: 'Locks Challenge', week: 12 }]);
    expect(locksWeekModel.updateLocksWeek).toHaveBeenCalled();
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([
      'Admin alert failed for Locks Challenge week 12: Missing Access',
    ]);
  });

  describe('opening the coming week', () => {
    it('creates, links and opens the week at 8am Eastern Tuesday, with one alert', async () => {
      mockOpeningWeek(13, week13Games);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [13]);
      expect(locksWeekModel.createAndOpenLocksWeek).toHaveBeenCalledWith(
        2026,
        13,
        ['week-13-game-1', 'week-13-game-2'],
      );
      expect(locksWeekModel.openLocksWeekWithGames).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
      const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
      expect(alert).toContain('Locks Challenge');
      expect(alert).toContain('week 13');
      expect(alert).toContain('has been opened');
    });

    it('opens nothing before 8am Eastern Tuesday', async () => {
      mockOpeningWeek(13, week13Games);

      const report = await syncSideGameWeeks(new Date('2026-11-24T12:59:00Z'));

      expect(report.opened).toEqual([]);
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
    });

    it('links and opens a closed week the automation owns', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: false } as never)
            : null,
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(locksWeekModel.openLocksWeekWithGames).toHaveBeenCalledWith(
        expect.objectContaining({ weekNumber: 13, isOpen: false }),
        ['week-13-game-1', 'week-13-game-2'],
      );
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
    });

    it('leaves an admin-owned week closed', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({
                ...week,
                weekNumber: 13,
                isOpen: false,
                autoManaged: false,
              } as never)
            : null,
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
      expect(locksWeekModel.openLocksWeekWithGames).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
    });

    it('leaves a week whose first game has already kicked off', async () => {
      mockOpeningWeek(13, [
        {
          id: 'started-game',
          status: 'in_game',
          gameStartTime: new Date('2026-11-22T18:00:00Z'),
        },
        {
          id: 'later-game',
          status: 'pre_game',
          gameStartTime: new Date('2026-11-30T01:15:00Z'),
        },
      ]);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
    });

    it('never opens week 18', async () => {
      mockOpeningWeek(18, [
        {
          id: 'week-18-game',
          status: 'pre_game',
          gameStartTime: new Date('2027-01-10T18:00:00Z'),
        },
      ]);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      // Week 18's stored games are read, to tell whether the playoffs have
      // started, but the week is never synced or opened.
      expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(2026, [18]);
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
    });

    it('opens on the Tuesday before a Wednesday kickoff', async () => {
      mockOpeningWeek(13, [
        {
          id: 'wednesday-game',
          status: 'pre_game',
          gameStartTime: new Date('2026-11-26T01:00:00Z'),
        },
      ]);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(locksWeekModel.createAndOpenLocksWeek).toHaveBeenCalledWith(
        2026,
        13,
        ['wednesday-game'],
      );
    });

    it('opens on the Tuesday before a Saturday kickoff', async () => {
      mockOpeningWeek(13, [
        {
          id: 'saturday-game',
          status: 'pre_game',
          gameStartTime: new Date('2026-11-28T18:00:00Z'),
        },
      ]);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(locksWeekModel.createAndOpenLocksWeek).toHaveBeenCalledWith(
        2026,
        13,
        ['saturday-game'],
      );
    });

    it('opens at 8am Eastern on the Tuesday before the fall DST change', async () => {
      mockOpeningWeek(9, [
        {
          id: 'edt-game',
          status: 'pre_game',
          gameStartTime: new Date('2026-11-01T17:00:00Z'),
        },
      ]);

      const early = await syncSideGameWeeks(new Date('2026-10-27T11:59:00Z'));
      expect(early.opened).toEqual([]);
      expect(locksWeekModel.createAndOpenLocksWeek).not.toHaveBeenCalled();

      const onTime = await syncSideGameWeeks(new Date('2026-10-27T12:00:00Z'));
      expect(onTime.opened).toEqual([{ game: 'Locks Challenge', week: 9 }]);
    });

    it('opens at 8am Eastern on the Tuesday before the spring DST change', async () => {
      mockOpeningWeek(2, [
        {
          id: 'edt-game',
          status: 'pre_game',
          gameStartTime: new Date('2026-03-08T17:00:00Z'),
        },
      ]);

      const early = await syncSideGameWeeks(new Date('2026-03-03T12:59:00Z'));
      expect(early.opened).toEqual([]);

      const onTime = await syncSideGameWeeks(new Date('2026-03-03T13:00:00Z'));
      expect(onTime.opened).toEqual([{ game: 'Locks Challenge', week: 2 }]);
    });

    it("syncs the next week when the coming week's slate is not stored yet", async () => {
      // getCurrentNflWeek stays on the finished week 12 because the week 13
      // slate is not stored; the opener syncs week 13 itself before opening.
      vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(12);
      vi.mocked(nflGameModel.getWeekNflGames).mockImplementation(
        async (_year, weekNumber) =>
          (weekNumber === 12 ? completeGames : week13Games) as never,
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [13]);
      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
    });

    it('scores the finished week before opening the next one', async () => {
      vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(13);
      vi.mocked(nflGameModel.getWeekNflGames).mockImplementation(
        async (_year, weekNumber) =>
          (weekNumber === 12 ? completeGames : week13Games) as never,
      );
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 12 ? ({ ...week, weekNumber: 12 } as never) : null,
      );

      const writes: string[] = [];
      vi.mocked(locksWeekModel.updateLocksWeek).mockImplementation(
        async locksWeek => {
          writes.push('score');
          return locksWeek as never;
        },
      );
      vi.mocked(locksWeekModel.createAndOpenLocksWeek).mockImplementation(
        async () => {
          writes.push('open');
          return {} as never;
        },
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.scored).toEqual([{ game: 'Locks Challenge', week: 12 }]);
      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(writes).toEqual(['score', 'open']);
      expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [12], {
        removeStaleGames: false,
      });
      expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [13]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
    });

    it('reports a week that fails to open without posting an alert', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.createAndOpenLocksWeek).mockRejectedValue(
        new Error('transaction failed'),
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      expect(report.errors).toEqual([
        'Locks Challenge week 13: transaction failed',
      ]);
      expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
    });

    it('alerts once when an existing closed week fails to open, then retries quietly', async () => {
      mockOpeningWeek(13, week13Games);
      let openAlertedAt: Date | null = null;
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({
                ...week,
                weekNumber: 13,
                isOpen: false,
                openAlertedAt,
              } as never)
            : null,
      );
      vi.mocked(locksWeekModel.openLocksWeekWithGames).mockRejectedValue(
        new Error('transaction failed'),
      );
      vi.mocked(locksWeekModel.markLocksWeekOpenAlerted).mockImplementation(
        async locksWeek => {
          openAlertedAt = new Date();
          return { ...locksWeek, openAlertedAt } as never;
        },
      );

      const first = await syncSideGameWeeks(tuesdayOpen);
      const second = await syncSideGameWeeks(tuesdayOpen);

      expect(first.opened).toEqual([]);
      expect(first.errors).toEqual([]);
      expect(second.opened).toEqual([]);
      expect(second.errors).toEqual([]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
      const alert = vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0];
      expect(alert).toContain('Locks Challenge');
      expect(alert).toContain('week 13');
      expect(alert).toContain('transaction failed');
      expect(locksWeekModel.markLocksWeekOpenAlerted).toHaveBeenCalledTimes(1);
    });

    it('leaves the Locks failure marker unset when the alert cannot post', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: false } as never)
            : null,
      );
      vi.mocked(locksWeekModel.openLocksWeekWithGames).mockRejectedValue(
        new Error('transaction failed'),
      );
      vi.mocked(adminAlerts.postAdminAlert).mockRejectedValue(
        new Error('Missing Access'),
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([
        'Admin alert failed for Locks Challenge week 13: Missing Access',
      ]);
      expect(locksWeekModel.markLocksWeekOpenAlerted).not.toHaveBeenCalled();
    });

    // Recording it would stop production from ever alerting that week, when a
    // dev machine shares its database.
    it('leaves the Locks failure marker unset when the alert was skipped', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: false } as never)
            : null,
      );
      vi.mocked(locksWeekModel.openLocksWeekWithGames).mockRejectedValue(
        new Error('transaction failed'),
      );
      vi.mocked(adminAlerts.postAdminAlert).mockResolvedValue({
        status: 'skipped',
        reason: 'Discord posting is off',
      });

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.warnings).toEqual([]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalled();
      expect(locksWeekModel.markLocksWeekOpenAlerted).not.toHaveBeenCalled();
    });

    it('reports a failed open alert as a warning without undoing the open', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(adminAlerts.postAdminAlert).mockRejectedValue(
        new Error('Missing Access'),
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([
        'Admin alert failed for Locks Challenge week 13: Missing Access',
      ]);
    });
  });

  describe('opening the Spread Pool', () => {
    it('opens the week when every game has a line, writing every line', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([
        { game: 'Locks Challenge', week: 13 },
        { game: 'Spread Pool', week: 13, detail: '2 games have lines' },
      ]);
      expect(poolWeekModel.createAndOpenPoolWeek).toHaveBeenCalledWith(
        2026,
        13,
        [
          { gameId: 'week-13-game-1', homeSpread: -3.5 },
          { gameId: 'week-13-game-2', homeSpread: -3.5 },
        ],
      );
      expect(poolWeekModel.writeClosedPoolWeekLines).not.toHaveBeenCalled();
      expect(poolWeekModel.openPoolWeekWithLines).not.toHaveBeenCalled();
      expect(report.warnings).toEqual([]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
      const poolAlert = vi
        .mocked(adminAlerts.postAdminAlert)
        .mock.calls.find(([message]) => message.includes('Spread Pool'))?.[0];
      expect(poolAlert).toContain('Spread Pool');
      expect(poolAlert).toContain('week 13');
      expect(poolAlert).toContain('has been opened');
      expect(poolAlert).toContain('2 games have lines');
    });

    it('leaves the week closed while writing the lines it has, alerting once', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      // Only the first matchup has a DraftKings line.
      globalThis.fetch = vi.fn(async () =>
        jsonResponse([week13Odds[0]]),
      ) as unknown as typeof fetch;

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(report.errors).toEqual([]);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalledWith(
        2026,
        13,
        [{ gameId: 'week-13-game-1', homeSpread: -3.5 }],
      );
      expect(poolWeekModel.createAndOpenPoolWeek).not.toHaveBeenCalled();
      expect(poolWeekModel.markPoolWeekOpenAlerted).toHaveBeenCalledWith(
        closedWeek,
      );
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
      const failureAlert = vi
        .mocked(adminAlerts.postAdminAlert)
        .mock.calls.find(([message]) =>
          message.includes('failed to open'),
        )?.[0];
      expect(failureAlert).toContain('Spread Pool');
      expect(failureAlert).toContain('week 13');
      expect(failureAlert).toContain('1 game has no line');
    });

    it('stays closed when an outcome has no point, rather than opening on a zero line', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      // The home team has no point yet, so it has no line: the week must stay
      // closed with only the line the away team does have.
      const noPointOdds = [
        {
          ...week13Odds[0],
          bookmakers: [
            {
              ...week13Odds[0].bookmakers[0],
              markets: [
                {
                  key: 'spreads',
                  outcomes: [
                    { name: 'Kansas City Chiefs', price: -110 },
                    { name: 'Buffalo Bills', price: -110, point: 3.5 },
                  ],
                },
              ],
            },
          ],
        },
        week13Odds[1],
      ];
      globalThis.fetch = vi.fn(async () =>
        jsonResponse(noPointOdds),
      ) as unknown as typeof fetch;

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalledWith(
        2026,
        13,
        [{ gameId: 'week-13-game-2', homeSpread: -3.5 }],
      );
      expect(poolWeekModel.createAndOpenPoolWeek).not.toHaveBeenCalled();
    });

    it('alerts once naming a missing API key and creates the week to hold it', async () => {
      mockOpeningWeek(13, week13Games);
      delete process.env.SPREADS_API_KEY;
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalledWith(
        2026,
        13,
        [],
      );
      expect(poolWeekModel.markPoolWeekOpenAlerted).toHaveBeenCalledWith(
        closedWeek,
      );
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
      const failureAlert = vi
        .mocked(adminAlerts.postAdminAlert)
        .mock.calls.find(([message]) =>
          message.includes('failed to open'),
        )?.[0];
      expect(failureAlert).toContain('SPREADS_API_KEY is missing.');
    });

    it('alerts once naming an API error', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      globalThis.fetch = vi.fn(async () => {
        throw new Error('The Odds API is down');
      }) as unknown as typeof fetch;

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalledWith(
        2026,
        13,
        [],
      );
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
      const failureAlert = vi
        .mocked(adminAlerts.postAdminAlert)
        .mock.calls.find(([message]) =>
          message.includes('failed to open'),
        )?.[0];
      expect(failureAlert).toContain('The Odds API is down');
    });

    it('posts nothing on a retry after the first failed open', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: true } as never)
            : null,
      );
      let poolRow: Record<string, unknown> | null = null;
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          (weekNumber === 13 ? poolRow : null) as never,
      );
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockImplementation(
        async (_year, weekNumber) => {
          poolRow = {
            ...poolWeek,
            weekNumber,
            isOpen: false,
            openAlertedAt: null,
          };
          return poolRow as never;
        },
      );
      vi.mocked(poolWeekModel.writeClosedPoolWeekLines).mockImplementation(
        async existing => existing,
      );
      vi.mocked(poolWeekModel.markPoolWeekOpenAlerted).mockImplementation(
        async existing => {
          poolRow = { ...existing, openAlertedAt: new Date() };
          return poolRow as never;
        },
      );
      globalThis.fetch = vi.fn(async () =>
        jsonResponse([week13Odds[0]]),
      ) as unknown as typeof fetch;

      const first = await syncSideGameWeeks(tuesdayOpen);
      const second = await syncSideGameWeeks(tuesdayOpen);

      expect(first.opened).toEqual([]);
      expect(second.opened).toEqual([]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
      expect(poolWeekModel.markPoolWeekOpenAlerted).toHaveBeenCalledTimes(1);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalledTimes(
        1,
      );
      expect(poolWeekModel.writeClosedPoolWeekLines).toHaveBeenCalledTimes(1);
    });

    it('opens a week that failed before, clearing the failure marker', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: true } as never)
            : null,
      );
      const markedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: new Date('2026-11-20T13:00:00Z'),
      };
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(
        markedWeek as never,
      );
      vi.mocked(poolWeekModel.openPoolWeekWithLines).mockResolvedValue({
        ...markedWeek,
        isOpen: true,
        openAlertedAt: null,
      } as never);

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([
        { game: 'Spread Pool', week: 13, detail: '2 games have lines' },
      ]);
      expect(poolWeekModel.openPoolWeekWithLines).toHaveBeenCalledWith(
        markedWeek,
        [
          { gameId: 'week-13-game-1', homeSpread: -3.5 },
          { gameId: 'week-13-game-2', homeSpread: -3.5 },
        ],
      );
      expect(poolWeekModel.createAndOpenPoolWeek).not.toHaveBeenCalled();
      expect(poolWeekModel.markPoolWeekOpenAlerted).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
      expect(vi.mocked(adminAlerts.postAdminAlert).mock.calls[0][0]).toContain(
        'has been opened',
      );
    });

    it('leaves an admin-owned week closed, empty and its odds unfetched', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue({
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        autoManaged: false,
        openAlertedAt: null,
      } as never);
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([{ game: 'Locks Challenge', week: 13 }]);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(
        poolWeekModel.createClosedPoolWeekWithLines,
      ).not.toHaveBeenCalled();
      expect(poolWeekModel.createAndOpenPoolWeek).not.toHaveBeenCalled();
      expect(poolWeekModel.writeClosedPoolWeekLines).not.toHaveBeenCalled();
      expect(poolWeekModel.openPoolWeekWithLines).not.toHaveBeenCalled();
      expect(poolWeekModel.markPoolWeekOpenAlerted).not.toHaveBeenCalled();
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(1);
    });

    it('reports a failed failure alert as a warning and leaves the marker unset', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: true } as never)
            : null,
      );
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      globalThis.fetch = vi.fn(async () =>
        jsonResponse([week13Odds[0]]),
      ) as unknown as typeof fetch;
      vi.mocked(adminAlerts.postAdminAlert).mockRejectedValue(
        new Error('Missing Access'),
      );

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.opened).toEqual([]);
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([
        'Admin alert failed for Spread Pool week 13: Missing Access',
      ]);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalled();
      // The marker must stay unset so the next run retries the alert.
      expect(poolWeekModel.markPoolWeekOpenAlerted).not.toHaveBeenCalled();
    });

    it('leaves the Spread Pool failure marker unset when the alert was skipped', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue({
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      } as never);
      globalThis.fetch = vi.fn(async () => ({
        ok: true,
        json: async () => [week13Odds[0]],
      })) as unknown as typeof fetch;
      vi.mocked(adminAlerts.postAdminAlert).mockResolvedValue({
        status: 'skipped',
        reason: 'Discord posting is off',
      });

      const report = await syncSideGameWeeks(tuesdayOpen);

      expect(report.warnings).toEqual([]);
      expect(poolWeekModel.createClosedPoolWeekWithLines).toHaveBeenCalled();
      expect(poolWeekModel.markPoolWeekOpenAlerted).not.toHaveBeenCalled();
    });

    it('retries the failure alert after a failed post', async () => {
      mockOpeningWeek(13, week13Games);
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockImplementation(
        async (_year, weekNumber) =>
          weekNumber === 13
            ? ({ ...week, weekNumber: 13, isOpen: true } as never)
            : null,
      );
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue(null);
      const closedWeek = {
        ...poolWeek,
        weekNumber: 13,
        isOpen: false,
        openAlertedAt: null,
      };
      vi.mocked(poolWeekModel.createClosedPoolWeekWithLines).mockResolvedValue(
        closedWeek as never,
      );
      globalThis.fetch = vi.fn(async () =>
        jsonResponse([week13Odds[0]]),
      ) as unknown as typeof fetch;
      vi.mocked(adminAlerts.postAdminAlert)
        .mockRejectedValueOnce(new Error('Missing Access'))
        .mockResolvedValueOnce({ status: 'posted', messages: 1 });

      const first = await syncSideGameWeeks(tuesdayOpen);
      const second = await syncSideGameWeeks(tuesdayOpen);

      expect(first.warnings).toEqual([
        'Admin alert failed for Spread Pool week 13: Missing Access',
      ]);
      expect(second.warnings).toEqual([]);
      expect(adminAlerts.postAdminAlert).toHaveBeenCalledTimes(2);
      expect(poolWeekModel.markPoolWeekOpenAlerted).toHaveBeenCalledTimes(1);
    });
  });
  describe('the Parlay Challenge', () => {
    // Week 6 is the coming week: Thursday's game is the first kickoff, so it
    // opens at 8am EDT on Tuesday 6 October. The fetch is the recorded
    // DraftKings pull, so no test can spend a real credit.
    const parlayWeek = {
      id: 'parlay-week-6',
      createdAt: new Date('2026-10-06T06:00:00Z'),
      updatedAt: new Date('2026-10-06T06:00:00Z'),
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
    const fullBoardCredits =
      CREDITS.gameOdds + CREDITS.props * WEEK6_EVENT_IDS.length;

    const parlayAlerts = () =>
      vi
        .mocked(adminAlerts.postAdminAlert)
        .mock.calls.map(([message]) => message)
        .filter(message => message.includes('Parlay Challenge'));

    beforeEach(() => {
      mockOpeningWeek(6, WEEK6_NFL_GAMES);
      // The other openers already have week 6 open, so only Parlay runs.
      vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue({
        ...week,
        weekNumber: 6,
      } as never);
      vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue({
        ...poolWeek,
        weekNumber: 6,
      } as never);
      vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
        null,
      );
      vi.mocked(parlayWeekModel.createClosedParlayWeek).mockResolvedValue(
        parlayWeek as never,
      );
      vi.mocked(parlayWeekModel.writeParlayWeekLines).mockResolvedValue({
        parlayWeek,
        created: 0,
        withdrawn: 0,
      } as never);
      vi.mocked(parlayWeekModel.openParlayWeekWithLines).mockResolvedValue({
        parlayWeek: { ...parlayWeek, isOpen: true },
        created: 0,
        withdrawn: 0,
      } as never);
      vi.mocked(parlayLineModel.getParlayLineCoverage).mockResolvedValue([]);
      vi.mocked(playerModel.getPlayersOnNflTeams).mockResolvedValue([]);
      vi.mocked(parlayWeekModel.recordParlayOpenAttempt).mockImplementation(
        async attempted =>
          ({
            ...attempted,
            openAttempts: attempted.openAttempts + 1,
          } as never),
      );
    });

    describe('opening', () => {
      it('opens at 8am Tuesday with every game on the board, and says what it spent', async () => {
        const api = stubOddsApi();

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.errors).toEqual([]);
        expect(report.opened).toEqual([
          {
            game: 'Parlay Challenge',
            week: 6,
            detail: `4 games are on the board (${fullBoardCredits} Odds API credits spent, 480 left)`,
          },
        ]);
        expect(api.propCalls()).toHaveLength(WEEK6_EVENT_IDS.length);
        // The week is written, and its attempt counted, before the call.
        expect(parlayWeekModel.createClosedParlayWeek).toHaveBeenCalledWith(
          2026,
          6,
        );
        expect(parlayWeekModel.recordParlayOpenAttempt).toHaveBeenCalledWith(
          parlayWeek,
        );
        const [opened, lines] = vi.mocked(
          parlayWeekModel.openParlayWeekWithLines,
        ).mock.calls[0];
        expect(opened).toEqual({ ...parlayWeek, openAttempts: 1 });
        expect(new Set(lines.map(line => line.nflGameId))).toEqual(
          new Set(WEEK6_NFL_GAMES.map(game => game.id)),
        );
        expect(lines.some(line => line.market === 'player_anytime_td')).toBe(
          true,
        );
        expect(parlayAlerts()).toEqual([
          expect.stringContaining('week 6 has been opened'),
        ]);
      });

      it('does not open, or spend a credit, before 8am Tuesday', async () => {
        const api = stubOddsApi();

        const report = await syncSideGameWeeks(
          new Date('2026-10-06T11:59:00Z'),
        );

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
        expect(parlayWeekModel.openParlayWeekWithLines).not.toHaveBeenCalled();
        expect(parlayWeekModel.createClosedParlayWeek).not.toHaveBeenCalled();
      });

      it('leaves a week an admin owns alone, without calling the Odds API', async () => {
        const api = stubOddsApi();
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          { ...parlayWeek, autoManaged: false },
        );

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
        expect(parlayWeekModel.writeParlayWeekLines).not.toHaveBeenCalled();
        expect(parlayWeekModel.openParlayWeekWithLines).not.toHaveBeenCalled();
      });

      it('never refreshes an open week on its own', async () => {
        const api = stubOddsApi();
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          { ...parlayWeek, isOpen: true },
        );

        const report = await syncSideGameWeeks(
          new Date('2026-10-07T12:00:00Z'),
        );

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
      });

      it('holds a partial board in a closed week, and tries again next run', async () => {
        stubOddsApi({ withoutGameLines: [WEEK6_EVENT_IDS[3]] });

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.opened).toEqual([]);
        expect(report.errors).toEqual([]);
        expect(parlayWeekModel.openParlayWeekWithLines).not.toHaveBeenCalled();
        const [held, lines] = vi.mocked(parlayWeekModel.writeParlayWeekLines)
          .mock.calls[0];
        expect(held).toEqual({ ...parlayWeek, openAttempts: 1 });
        // Every game's props still came, so the admin sees all it has.
        expect(lines.length).toBeGreaterThan(0);
        // No alert until the last attempt; the run report says what happened.
        expect(parlayAlerts()).toEqual([]);
        expect(report.warnings).toEqual([
          expect.stringContaining(
            'attempt 1 of 4 to open failed: 1 game has no lines.',
          ),
        ]);
      });

      it('retries asking only for the props still missing', async () => {
        const api = stubOddsApi();
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          { ...parlayWeek, openAttempts: 1 },
        );
        // Every game but the last already has its props from the first try.
        vi.mocked(parlayLineModel.getParlayLineCoverage).mockResolvedValue(
          WEEK6_NFL_GAMES.slice(0, 3).flatMap(game => [
            { nflGameId: game.id, market: 'h2h' },
            { nflGameId: game.id, market: 'player_anytime_td' },
          ]),
        );

        const report = await syncSideGameWeeks(
          new Date('2026-10-06T18:00:00Z'),
        );

        expect(report.opened.map(action => action.week)).toEqual([6]);
        expect(api.propCalls()).toHaveLength(1);
        expect(parlayWeekModel.createClosedParlayWeek).not.toHaveBeenCalled();
        expect(
          vi.mocked(parlayWeekModel.openParlayWeekWithLines).mock.calls[0][0],
        ).toEqual({ ...parlayWeek, openAttempts: 2 });
      });

      it('alerts once its last attempt fails, and says it will not try again', async () => {
        stubOddsApi({ withoutGameLines: [WEEK6_EVENT_IDS[3]] });
        const tried = { ...parlayWeek, openAttempts: 3 };
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          tried,
        );

        const report = await syncSideGameWeeks(
          new Date('2026-10-07T06:00:00Z'),
        );

        expect(report.opened).toEqual([]);
        expect(parlayAlerts()).toEqual([
          expect.stringContaining(
            'week 6 failed to open after 4 automatic attempts: 1 game has no lines.',
          ),
        ]);
        expect(parlayAlerts()[0]).toContain('It will not try again');
        expect(parlayWeekModel.markParlayWeekOpenAlerted).toHaveBeenCalledWith({
          ...tried,
          openAttempts: 4,
        });
      });

      it('never calls the Odds API again once its attempts are used up', async () => {
        const api = stubOddsApi();
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          {
            ...parlayWeek,
            openAttempts: 4,
            openAlertedAt: new Date('2026-10-07T06:00:00Z'),
          },
        );

        for (const at of ['2026-10-07T12:00:00Z', '2026-10-07T18:00:00Z']) {
          const report = await syncSideGameWeeks(new Date(at));
          expect(report.opened).toEqual([]);
        }

        expect(api.fetchMock).not.toHaveBeenCalled();
        expect(parlayWeekModel.recordParlayOpenAttempt).not.toHaveBeenCalled();
        expect(parlayWeekModel.writeParlayWeekLines).not.toHaveBeenCalled();
        expect(parlayWeekModel.openParlayWeekWithLines).not.toHaveBeenCalled();
        expect(parlayAlerts()).toEqual([]);
      });

      it('re-posts only the alert when Discord was down, without calling the Odds API', async () => {
        const api = stubOddsApi();
        const usedUp = { ...parlayWeek, openAttempts: 4 };
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          usedUp,
        );

        const report = await syncSideGameWeeks(
          new Date('2026-10-07T12:00:00Z'),
        );

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
        expect(parlayAlerts()).toEqual([
          expect.stringContaining('It will not try again'),
        ]);
        expect(parlayWeekModel.markParlayWeekOpenAlerted).toHaveBeenCalledWith(
          usedUp,
        );
      });

      it('names a missing API key, without calling the API', async () => {
        const api = stubOddsApi();
        delete process.env.SPREADS_API_KEY;

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
        expect(parlayWeekModel.createClosedParlayWeek).toHaveBeenCalledWith(
          2026,
          6,
        );
        expect(report.warnings).toEqual([
          expect.stringContaining('SPREADS_API_KEY is missing.'),
        ]);
      });

      it('opens a game whose props failed with its game lines, and warns', async () => {
        stubOddsApi({ failProps: [WEEK6_EVENT_IDS[0]] });

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.opened.map(action => action.game)).toEqual([
          'Parlay Challenge',
        ]);
        const missing =
          'Props failed to load for 1 game: press Update Lines on the admin page to add them.';
        expect(report.warnings).toEqual([expect.stringContaining(missing)]);
        // The admin reading the opened alert learns the board is short.
        expect(parlayAlerts()).toEqual([
          expect.stringMatching(
            /week 6 has been opened\. 4 games .*\. Props failed/,
          ),
        ]);
        expect(parlayAlerts()[0]).toContain(missing);
      });

      it('never opens week 18', async () => {
        const api = stubOddsApi();
        vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(18);
        vi.mocked(nflGameModel.getWeekNflGames).mockImplementation(
          async (_year, week) =>
            (week === 18
              ? WEEK6_NFL_GAMES.map(game => ({ ...game, week: 18 }))
              : []) as never,
        );

        const report = await syncSideGameWeeks(WEEK6_OPENS);

        expect(report.opened).toEqual([]);
        expect(api.fetchMock).not.toHaveBeenCalled();
      });

      describe('the playoffs', () => {
        const played = {
          ...WEEK6_NFL_GAMES[0],
          gameStartTime: new Date('2026-10-01T17:00:00Z'),
        };
        /** Rounds up to `last` played; `coming` is the round to open. */
        const playoffSchedule = (comingWeek: number, coming: unknown[]) =>
          vi
            .mocked(nflGameModel.getWeekNflGames)
            .mockImplementation(
              async (_year, week) =>
                (week < comingWeek
                  ? [{ ...played, week }]
                  : week === comingWeek
                  ? coming
                  : []) as never,
            );

        beforeEach(() => {
          // Through the playoffs the current week stays on 18.
          vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(18);
        });

        it('opens the coming round on its Tuesday, for the Parlay Challenge only', async () => {
          const api = stubOddsApi();
          playoffSchedule(22, [{ ...WEEK6_NFL_GAMES[0], week: 22 }]);

          const report = await syncSideGameWeeks(WEEK6_OPENS);

          expect(report.errors).toEqual([]);
          expect(
            report.opened.map(action => [action.game, action.week]),
          ).toEqual([['Parlay Challenge', 22]]);
          expect(parlayWeekModel.createClosedParlayWeek).toHaveBeenCalledWith(
            2026,
            22,
          );
          expect(parlayWeekModel.openParlayWeekWithLines).toHaveBeenCalled();
          expect(api.fetchMock).toHaveBeenCalled();
          // The other side games stop at week 17.
          expect(
            locksWeekModel.getLocksWeekByYearAndWeek,
          ).not.toHaveBeenCalledWith(2026, 22);
          expect(
            poolWeekModel.getPoolWeekByYearAndWeek,
          ).not.toHaveBeenCalledWith(2026, 22);
        });

        it('does nothing in a season without playoffs, even once a round is set or overdue', async () => {
          const api = stubOddsApi();
          vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
            year: 2027,
          } as never);
          playoffSchedule(22, [{ ...WEEK6_NFL_GAMES[0], week: 22 }]);
          const opening = await syncSideGameWeeks(WEEK6_OPENS);
          playoffSchedule(20, []);
          const overdue = await syncSideGameWeeks(BRACKET_DUE);

          for (const report of [opening, overdue]) {
            expect(report.errors).toEqual([]);
            expect(report.opened).toEqual([]);
          }
          // Not even Sleeper is asked for the rounds.
          for (const week of [19, 20, 21, 22]) {
            expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(2027, [
              week,
            ]);
          }
          expect(api.fetchMock).not.toHaveBeenCalled();
          expect(parlayWeekModel.createClosedParlayWeek).not.toHaveBeenCalled();
          expect(parlayAlerts()).toEqual([]);
        });

        it('waits, without calling the Odds API, until every game of the round is set', async () => {
          const api = stubOddsApi();
          // Four of the Wild Card's six: two matchups are still "TBD".
          playoffSchedule(
            19,
            WEEK6_NFL_GAMES.map(game => ({ ...game, week: 19 })),
          );

          const report = await syncSideGameWeeks(WEEK6_OPENS);

          expect(report.opened).toEqual([]);
          expect(api.fetchMock).not.toHaveBeenCalled();
          expect(parlayWeekModel.createClosedParlayWeek).not.toHaveBeenCalled();
          // Before the Wednesday after the round before, it waits quietly.
          expect(parlayAlerts()).toEqual([]);
        });

        // The round before kicked off Thursday 1 October, so Sleeper should
        // have the whole Wild Card by 8am EDT on Wednesday 7 October.
        const BRACKET_DUE = new Date('2026-10-07T12:00:00Z');

        it('alerts once, with no attempt used, if the round is still short on Wednesday', async () => {
          const api = stubOddsApi();
          playoffSchedule(
            19,
            WEEK6_NFL_GAMES.map(game => ({ ...game, week: 19 })),
          );
          const marker = { ...parlayWeek, weekNumber: 19 };
          vi.mocked(parlayWeekModel.createClosedParlayWeek).mockResolvedValue(
            marker as never,
          );

          const report = await syncSideGameWeeks(BRACKET_DUE);

          expect(report.errors).toEqual([]);
          expect(api.fetchMock).not.toHaveBeenCalled();
          expect(parlayAlerts()).toEqual([
            expect.stringContaining(
              "week 19 is waiting on Sleeper: it lists 4 of the round's 6 games",
            ),
          ]);
          expect(
            parlayWeekModel.markParlayWeekBracketAlerted,
          ).toHaveBeenCalledWith(marker);
          // The marker week keeps every attempt for when the round is in.
          expect(
            parlayWeekModel.recordParlayOpenAttempt,
          ).not.toHaveBeenCalled();
        });

        it('alerts when the next round has no games at all by Wednesday', async () => {
          stubOddsApi();
          playoffSchedule(20, []);

          await syncSideGameWeeks(BRACKET_DUE);

          expect(parlayAlerts()).toEqual([
            expect.stringContaining("it lists 0 of the round's 4 games"),
          ]);
        });

        it('does not alert about the same round twice', async () => {
          stubOddsApi();
          playoffSchedule(20, []);
          vi.mocked(
            parlayWeekModel.getParlayWeekByYearAndWeek,
          ).mockResolvedValue({
            ...parlayWeek,
            weekNumber: 20,
            bracketAlertedAt: BRACKET_DUE,
          });

          await syncSideGameWeeks(new Date('2026-10-07T18:00:00Z'));

          expect(parlayAlerts()).toEqual([]);
        });

        it('opens a round it alerted about, once Sleeper has all of it', async () => {
          const api = stubOddsApi();
          playoffSchedule(22, [{ ...WEEK6_NFL_GAMES[0], week: 22 }]);
          const marker = {
            ...parlayWeek,
            weekNumber: 22,
            bracketAlertedAt: new Date('2026-10-05T12:00:00Z'),
          };
          vi.mocked(
            parlayWeekModel.getParlayWeekByYearAndWeek,
          ).mockResolvedValue(marker);

          const report = await syncSideGameWeeks(WEEK6_OPENS);

          expect(report.opened.map(action => action.week)).toEqual([22]);
          expect(api.fetchMock).toHaveBeenCalled();
          expect(parlayWeekModel.recordParlayOpenAttempt).toHaveBeenCalledWith(
            marker,
          );
        });

        it('waits, without calling the Odds API, while the next round has no games', async () => {
          const api = stubOddsApi();
          playoffSchedule(20, []);

          const report = await syncSideGameWeeks(WEEK6_OPENS);

          expect(report.opened).toEqual([]);
          expect(api.fetchMock).not.toHaveBeenCalled();
        });
      });
    });

    describe('scoring', () => {
      const dallasGame = {
        ...WEEK6_NFL_GAMES[0],
        status: 'complete',
        homeTeamScore: 27,
        awayTeamScore: 17,
      };
      const spread = {
        id: 'line-dal-spread',
        parlayWeekId: 'parlay-week-6',
        nflGameId: dallasGame.id,
        nflGame: dallasGame,
        market: 'spreads',
        selection: 'Dallas Cowboys',
        playerName: null,
        player: null,
        point: -8.5,
        priceAmerican: -110,
        result: 'PENDING',
      };
      const firstTd = {
        ...spread,
        id: 'line-first-td',
        market: 'player_1st_td',
        selection: 'Yes',
        playerName: 'CeeDee Lamb',
        player: { sleeperId: '6786' },
        point: null,
        priceAmerican: 600,
      };
      const parlayWith = (...lines: { id: string }[]) => ({
        id: 'parlay-1',
        userId: 'user-1',
        slot: 1,
        legs: lines.map(line => ({ lineId: line.id, line })),
      });
      const now = new Date('2026-10-13T04:00:00Z');

      beforeEach(() => {
        // Locks and the Spread Pool have already scored week 6.
        vi.mocked(locksWeekModel.getLocksWeekByYearAndWeek).mockResolvedValue({
          ...week,
          weekNumber: 6,
          isWeekScored: true,
        } as never);
        vi.mocked(poolWeekModel.getPoolWeekByYearAndWeek).mockResolvedValue({
          ...poolWeek,
          weekNumber: 6,
          isWeekScored: true,
        } as never);
        vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(6);
        vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
          dallasGame,
        ] as never);
        vi.mocked(
          parlayWeekModel.getParlayWeekByYearAndWeek,
        ).mockImplementation(async (_year, weekNumber) =>
          weekNumber === 6 ? { ...parlayWeek, isOpen: true } : null,
        );
      });

      it('scores a completed open week once, grading each parlay, and alerts the hits', async () => {
        const moneyline = {
          ...spread,
          id: 'line-dal-ml',
          market: 'h2h',
          point: null,
          priceAmerican: -400,
        };
        vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([
          spread,
          moneyline,
        ] as never);
        vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([
          parlayWith(spread, moneyline),
        ] as never);

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([
          { game: 'Parlay Challenge', week: 6, detail: '1 of 1 parlay hit' },
        ]);
        expect(parlayLineModel.updateParlayLineResults).toHaveBeenCalledWith([
          { id: 'line-dal-spread', before: 'PENDING', result: 'WON' },
          { id: 'line-dal-ml', before: 'PENDING', result: 'WON' },
        ]);
        const [[grade]] = vi.mocked(parlayModel.updateParlayGrades).mock
          .calls[0];
        expect(grade).toEqual(
          expect.objectContaining({ id: 'parlay-1', result: 'WON' }),
        );
        // A team's moneyline and its own spread win together, so the pair
        // is priced as a same-game parlay, under the plain product.
        expect(grade.decimalOdds).toBeLessThan((1 + 100 / 110) * 1.25);
        expect(grade.decimalOdds).toBeGreaterThan(1.25);
        expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 'parlay-week-6',
            isWeekScored: true,
            autoManaged: true,
          }),
        );
        // Game lines settle from the score; Sleeper is not asked.
        expect(sleeper.getWeeklyStats).not.toHaveBeenCalled();
        expect(parlayAlerts()).toEqual([
          expect.stringContaining('week 6 has been scored. 1 of 1 parlay hit'),
        ]);
      });

      it('leaves the week alone while any of its games is still to play', async () => {
        vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
          { ...dallasGame, status: 'in_game' },
        ] as never);

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([]);
        expect(parlayModel.updateParlayGrades).not.toHaveBeenCalled();
        expect(parlayWeekModel.updateParlayWeek).not.toHaveBeenCalled();
      });

      it('keeps a week waiting on a player nobody could match, and alerts once', async () => {
        // First touchdown settles from Sleeper now; only a prop whose player
        // matched no one is left to an admin.
        const unmatched = { ...firstTd, player: null };
        vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([
          spread,
          unmatched,
        ] as never);
        vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([
          parlayWith(spread, unmatched),
        ] as never);

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([]);
        expect(parlayModel.updateParlayGrades).toHaveBeenCalledWith([
          expect.objectContaining({ id: 'parlay-1', result: 'PENDING' }),
        ]);
        expect(parlayWeekModel.updateParlayWeek).not.toHaveBeenCalled();
        expect(parlayAlerts()).toEqual([
          expect.stringContaining('week 6 cannot be scored yet'),
        ]);
        expect(parlayWeekModel.markParlayWeekScoreAlerted).toHaveBeenCalled();

        // The Monday-night runs after it stay quiet.
        vi.mocked(adminAlerts.postAdminAlert).mockClear();
        vi.mocked(
          parlayWeekModel.getParlayWeekByYearAndWeek,
        ).mockImplementation(async (_year, weekNumber) =>
          weekNumber === 6
            ? { ...parlayWeek, isOpen: true, scoreAlertedAt: new Date() }
            : null,
        );
        await syncSideGameWeeks(now);
        expect(parlayAlerts()).toEqual([]);
      });

      it('scores a parlay already lost, even with a leg still to settle by hand', async () => {
        const lostSpread = { ...spread, point: -10.5 };
        const unmatched = { ...firstTd, player: null };
        vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([
          lostSpread,
          unmatched,
        ] as never);
        vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([
          parlayWith(lostSpread, unmatched),
        ] as never);

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([
          { game: 'Parlay Challenge', week: 6, detail: '0 of 1 parlay hit' },
        ]);
      });

      it('leaves a week that never opened alone, since nothing was entered', async () => {
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          parlayWeek,
        );

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([]);
        expect(parlayLineModel.getPickedParlayLines).not.toHaveBeenCalled();
      });

      it('leaves a week an admin owns alone', async () => {
        vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
          { ...parlayWeek, isOpen: true, autoManaged: false },
        );

        const report = await syncSideGameWeeks(now);

        expect(report.scored).toEqual([]);
        expect(syncs.syncNflGameWeek).not.toHaveBeenCalledWith(2026, [6], {
          removeStaleGames: false,
        });
      });
    });
  });
});
