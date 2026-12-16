import { scoreParlayWeek } from './parlay.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as sleeper from '~/libs/sleeper/api.server';
import * as syncs from '~/libs/syncs.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as parlayModel from '~/models/parlay.server';
import * as parlayLineModel from '~/models/parlayline.server';
import * as parlayWeekModel from '~/models/parlayweek.server';

vi.mock('~/libs/admin-alerts.server', () => ({
  postAdminAlert: vi.fn(),
}));
vi.mock('~/libs/sleeper/api.server');
vi.mock('~/libs/syncs.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayline.server');
vi.mock('~/models/parlayweek.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

const parlayWeek = {
  id: 'parlay-week-6',
  createdAt: new Date('2026-10-06'),
  updatedAt: new Date('2026-10-06'),
  year: 2026,
  weekNumber: 6,
  isOpen: true,
  isWeekScored: false,
  autoManaged: true,
  openAlertedAt: null,
  scoreAlertedAt: null,
  openAttempts: 0,
  bracketAlertedAt: null,
  linesFetchedAt: new Date('2026-10-06'),
};

// Dallas beat Tampa Bay 27-17.
const nflGame = {
  id: 'game-DAL',
  homeTeam: { name: 'Dallas Cowboys' },
  awayTeam: { name: 'Tampa Bay Buccaneers' },
  homeTeamScore: 27,
  awayTeamScore: 17,
  status: 'complete',
};

type Line = {
  id: string;
  market: string;
  selection: string;
  playerName: string | null;
  player: { sleeperId: string } | null;
  point: number | null;
  priceAmerican: number;
  result: string;
};

const gameLine = (over: Partial<Line>): Line => ({
  id: 'line',
  market: 'spreads',
  selection: 'Dallas Cowboys',
  playerName: null,
  player: null,
  point: -8.5,
  priceAmerican: -110,
  result: 'PENDING',
  ...over,
});
const prop = (over: Partial<Line>): Line =>
  gameLine({
    market: 'player_reception_yds',
    selection: 'Over',
    playerName: 'CeeDee Lamb',
    player: { sleeperId: '6786' },
    point: 79.5,
    ...over,
  });

function givenParlay(...lines: Line[]) {
  const withGame = lines.map(line => ({ ...line, nflGame }));
  vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue(
    withGame as never,
  );
  vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([
    {
      id: 'parlay-1',
      legs: withGame.map(line => ({ lineId: line.id, line })),
    },
  ] as never);
}

// The week's game as stored: played, and still listed by Sleeper.
const storedGame = {
  id: 'game-DAL',
  sleeperGameId: 'sleeper-DAL',
  status: 'complete',
  gameStartTime: new Date('2026-10-11T17:00:00Z'),
};

const gradeOf = () =>
  vi.mocked(parlayModel.updateParlayGrades).mock.calls[0][0][0];
const lineResults = () =>
  Object.fromEntries(
    vi
      .mocked(parlayLineModel.updateParlayLineResults)
      .mock.calls.flatMap(([rows]) => rows)
      .map(row => [row.id, row.result]),
  );

describe('scoreParlayWeek', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue(
      parlayWeek,
    );
    vi.mocked(syncs.syncNflGameWeek).mockResolvedValue({
      listedGameIds: new Set([storedGame.sleeperGameId]),
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      storedGame,
    ] as never);
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({
      '6786': { rec_yd: 112, rec: 8 },
    } as never);
    vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([]);
    vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([]);
  });

  it('settles props from the players’ Sleeper stats', async () => {
    givenParlay(
      gameLine({ id: 'spread' }),
      prop({ id: 'lamb-over' }),
      prop({ id: 'lamb-under', selection: 'Under', point: 120.5 }),
    );

    const result = await scoreParlayWeek(2026, 6);

    expect(sleeper.getWeeklyStats).toHaveBeenCalledWith(2026, 6);
    expect(lineResults()).toEqual({
      spread: 'WON',
      'lamb-over': 'WON',
      'lamb-under': 'WON',
    });
    expect(gradeOf().result).toBe('WON');
    expect(result).toEqual({
      scored: true,
      message: 'Week has been scored: 1 of 1 parlay hit',
      detail: '1 of 1 parlay hit',
    });
  });

  it('voids the leg of a player who did not play, and pays on the rest', async () => {
    givenParlay(
      gameLine({ id: 'spread' }),
      gameLine({ id: 'ml', market: 'h2h', point: null, priceAmerican: -400 }),
      prop({ id: 'scratched', player: { sleeperId: 'not-in-stats' } }),
    );

    await scoreParlayWeek(2026, 6);

    expect(lineResults().scratched).toBe('VOID');
    const grade = gradeOf();
    expect(grade.result).toBe('WON');
    expect(grade.decimalOdds).toBeCloseTo((1 + 100 / 110) * 1.25, 5);
  });

  it('refuses to score when Sleeper returns no stats, rather than void every prop', async () => {
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({} as never);
    givenParlay(gameLine({ id: 'spread' }), prop({ id: 'lamb-over' }));

    const result = await scoreParlayWeek(2026, 6);

    expect(result).toEqual({
      scored: false,
      message:
        'Sleeper returned no stats for this week, scoring cannot proceed',
    });
    expect(parlayLineModel.updateParlayLineResults).not.toHaveBeenCalled();
  });

  it('voids the legs on a game moved out of the week', async () => {
    const postponed = { ...nflGame, status: 'pre_game' };
    vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([
      {
        ...gameLine({
          id: 'moved',
          market: 'totals',
          selection: 'Under',
          point: 44.5,
        }),
        nflGame: postponed,
      },
    ] as never);
    vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([]);

    await scoreParlayWeek(2026, 6);

    expect(lineResults().moved).toBe('VOID');
  });

  it('drops a pushed leg, as DraftKings does', async () => {
    givenParlay(
      gameLine({ id: 'push', point: -10 }),
      gameLine({ id: 'ml', market: 'h2h', point: null, priceAmerican: 150 }),
    );

    await scoreParlayWeek(2026, 6);

    expect(lineResults().push).toBe('PUSH');
    expect(gradeOf()).toEqual({
      id: 'parlay-1',
      result: 'WON',
      decimalOdds: 2.5,
    });
  });

  it('leaves a player it could not match for an admin, rather than voiding them', async () => {
    givenParlay(
      gameLine({ id: 'spread' }),
      prop({ id: 'nobody', player: null }),
    );

    const result = await scoreParlayWeek(2026, 6);

    expect(lineResults().nobody).toBeUndefined();
    expect(gradeOf().result).toBe('PENDING');
    expect(result).toEqual({
      scored: false,
      message: '1 parlay is waiting on 1 line to be settled by hand',
      needsAdmin: true,
    });
    expect(parlayWeekModel.updateParlayWeek).not.toHaveBeenCalled();
  });

  it('settles first touchdown and sacks from Sleeper, with no admin', async () => {
    vi.mocked(sleeper.getWeeklyStats).mockResolvedValue({
      '6786': { rec_td: 1, first_td: 1 },
      '7000': { idp_sack: 1.5 },
    } as never);
    givenParlay(
      gameLine({ id: 'spread' }),
      prop({
        id: 'first-td',
        market: 'player_1st_td',
        selection: 'Yes',
        point: null,
      }),
      prop({
        id: 'sacks',
        market: 'player_sacks',
        playerName: 'Micah Parsons',
        player: { sleeperId: '7000' },
        point: 0.5,
      }),
    );

    const result = await scoreParlayWeek(2026, 6);

    expect(lineResults()).toEqual({
      spread: 'WON',
      'first-td': 'WON',
      sacks: 'WON',
    });
    expect(result.scored).toBe(true);
  });

  it('keeps a result an admin settled by hand', async () => {
    givenParlay(
      gameLine({ id: 'spread' }),
      prop({
        id: 'first-td',
        market: 'player_1st_td',
        selection: 'Yes',
        point: null,
        result: 'WON',
      }),
    );

    const result = await scoreParlayWeek(2026, 6, { byAdmin: true });

    expect(lineResults()['first-td']).toBeUndefined();
    expect(gradeOf().result).toBe('WON');
    expect(result.scored).toBe(true);
    expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith(
      expect.objectContaining({ isWeekScored: true, autoManaged: false }),
    );
  });

  // 27 + 17 = 44, so the over on 47.5 loses.
  it('does not ask Sleeper when only game lines were picked', async () => {
    givenParlay(
      gameLine({ id: 'spread' }),
      gameLine({
        id: 'total',
        market: 'totals',
        selection: 'Over',
        point: 47.5,
      }),
    );

    await scoreParlayWeek(2026, 6);

    expect(sleeper.getWeeklyStats).not.toHaveBeenCalled();
    expect(lineResults()).toEqual({ spread: 'WON', total: 'LOST' });
  });

  it('hands a week still in play to the admin who pressed Score', async () => {
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      { ...storedGame, status: 'in_game' },
    ] as never);

    const result = await scoreParlayWeek(2026, 6, {
      byAdmin: true,
      removeStaleGames: true,
    });

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [6], {
      removeStaleGames: true,
    });
    expect(result.scored).toBe(false);
    expect(parlayWeekModel.updateParlayWeek).toHaveBeenCalledWith(
      expect.objectContaining({ autoManaged: false, isWeekScored: false }),
    );
    expect(parlayModel.updateParlayGrades).not.toHaveBeenCalled();
  });

  it('scores a playoff week from its synced games and stats', async () => {
    vi.mocked(parlayWeekModel.getParlayWeekByYearAndWeek).mockResolvedValue({
      ...parlayWeek,
      weekNumber: 19,
      autoManaged: false,
    });
    givenParlay(
      gameLine({ id: 'spread' }),
      prop({ id: 'lamb-over' }),
      prop({ id: 'lamb-under', selection: 'Under', point: 120.5 }),
    );

    const result = await scoreParlayWeek(2026, 19, { byAdmin: true });

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [19], {
      removeStaleGames: false,
    });
    // The client turns week 19 into Sleeper's postseason week 1.
    expect(sleeper.getWeeklyStats).toHaveBeenCalledWith(2026, 19);
    expect(result.scored).toBe(true);
  });

  describe('a game Sleeper no longer lists', () => {
    // Sleeper dropped the Giants game and never reissued it.
    const droppedGame = {
      id: 'game-NYG',
      sleeperGameId: 'sleeper-NYG',
      status: 'pre_game',
      gameStartTime: new Date('2026-10-11T17:00:00Z'),
    };
    const givenWeek = (games: (typeof storedGame)[], listed: string[]) => {
      vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue(games as never);
      vi.mocked(syncs.syncNflGameWeek).mockResolvedValue({
        listedGameIds: new Set(listed),
      });
      const onDropped = {
        ...gameLine({ id: 'giants-ml', market: 'h2h', point: null }),
        nflGame: { ...nflGame, id: droppedGame.id, status: 'pre_game' },
      };
      const played = { ...gameLine({ id: 'spread' }), nflGame };
      vi.mocked(parlayLineModel.getPickedParlayLines).mockResolvedValue([
        played,
        onDropped,
      ] as never);
      vi.mocked(parlayModel.getParlaysByWeek).mockResolvedValue([
        {
          id: 'parlay-1',
          legs: [played, onDropped].map(line => ({ lineId: line.id, line })),
        },
      ] as never);
    };

    it('scores the week, voiding the legs on that game', async () => {
      givenWeek([storedGame, droppedGame], [storedGame.sleeperGameId]);

      const result = await scoreParlayWeek(2026, 6);

      expect(result.scored).toBe(true);
      // A reissued game of the same teams would take the lines first.
      expect(syncs.moveParlayLinesToRealGames).toHaveBeenCalledWith(2026, [
        droppedGame.id,
      ]);
      expect(lineResults()).toEqual({ spread: 'WON', 'giants-ml': 'VOID' });
      expect(gradeOf()).toMatchObject({ result: 'WON' });
    });

    it('waits until a day past its kickoff, in case Sleeper only missed it once', async () => {
      givenWeek(
        [
          storedGame,
          { ...droppedGame, gameStartTime: new Date(Date.now() - 3600_000) },
        ],
        [storedGame.sleeperGameId],
      );

      const result = await scoreParlayWeek(2026, 6);

      expect(result.scored).toBe(false);
      expect(syncs.moveParlayLinesToRealGames).not.toHaveBeenCalled();
      expect(parlayLineModel.updateParlayLineResults).not.toHaveBeenCalled();
    });

    it('drops nothing when Sleeper answers with no games at all', async () => {
      givenWeek([storedGame, droppedGame], []);

      const result = await scoreParlayWeek(2026, 6);

      expect(result).toEqual({
        scored: false,
        message: 'Not all games have been completed, scoring cannot proceed',
      });
      expect(parlayLineModel.updateParlayLineResults).not.toHaveBeenCalled();
    });
  });

  it('refuses a week with no games rather than reading it as complete', async () => {
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([]);
    givenParlay(gameLine({ id: 'spread' }));

    const result = await scoreParlayWeek(2026, 19, { byAdmin: true });

    expect(result).toEqual({
      scored: false,
      message: 'No NFL games are stored for this week, scoring cannot proceed',
    });
    expect(parlayModel.updateParlayGrades).not.toHaveBeenCalled();
  });

  it('refuses a week after the Super Bowl', async () => {
    const result = await scoreParlayWeek(2026, 23, { byAdmin: true });

    expect(result.scored).toBe(false);
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalled();
  });
});
