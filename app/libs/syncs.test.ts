import { syncAdp, syncNflGameWeek } from './syncs.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sleeperApi from '~/libs/sleeper/api.server';
import * as dfsSurvivorModel from '~/models/dfssurvivorweek.server';
import * as draftPickModel from '~/models/draftpick.server';
import type { League } from '~/models/league.server';
import * as leagueModel from '~/models/league.server';
import * as locksGameModel from '~/models/locksgame.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as nflTeamModel from '~/models/nflteam.server';
import * as parlayLineModel from '~/models/parlayline.server';
import * as playerModel from '~/models/players.server';
import * as poolGameModel from '~/models/poolgame.server';
import * as qbOptionModel from '~/models/qbstreamingweekoption.server';
import * as seasonModel from '~/models/season.server';
import * as seasonWeekModel from '~/models/seasonWeek.server';
import * as teamModel from '~/models/team.server';

vi.mock('~/models/draftpick.server');
vi.mock('~/models/league.server');
vi.mock('~/models/players.server');
vi.mock('~/models/team.server');
vi.mock('~/libs/sleeper/api.server');
vi.mock('~/models/dfssurvivorweek.server');
vi.mock('~/models/locksgame.server');
vi.mock('~/models/qbstreamingweekoption.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/nflteam.server');
vi.mock('~/models/parlayline.server');
vi.mock('~/models/poolgame.server');
vi.mock('~/models/season.server');
vi.mock('~/models/seasonWeek.server');
vi.mock('~/db.server', () => ({
  prisma: {},
}));

describe('syncAdp', () => {
  const realFetch = globalThis.fetch;

  const league = {
    id: 'league-1',
    name: 'Champions',
    year: 2024,
    sleeperLeagueId: 'sleeper-league-1',
    sleeperDraftId: 'sleeper-draft-1',
    isDrafted: false,
    isActive: true,
    tier: 1,
    draftDateTime: null,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  } as League;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(draftPickModel.getDraftPicks).mockResolvedValue(null as never);
    vi.mocked(playerModel.getPlayers).mockResolvedValue([] as never);
    vi.mocked(teamModel.getTeams).mockResolvedValue([] as never);
    vi.mocked(leagueModel.updateLeague).mockResolvedValue({} as never);
    vi.mocked(sleeperApi.getDraftPicksWithOwners).mockResolvedValue([]);

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => [],
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // syncLeague writes the draft date it pulled from Sleeper and then calls
  // syncAdp with the league object it was handed, which still holds the old
  // date. Writing the whole object back here used to undo that write, so an
  // undrafted league never picked up its draft time.
  it('only writes isDrafted, leaving the rest of the league row alone', async () => {
    await syncAdp(league);

    expect(leagueModel.updateLeague).toHaveBeenCalledWith({
      id: 'league-1',
      isDrafted: false,
    });
  });
});

describe('syncNflGameWeek', () => {
  const sleeperGame = (gameId: string, week: number) => ({
    game_id: gameId,
    week,
    status: 'pre_game',
    metadata: {
      home_team: 'SEA',
      away_team: 'SF',
      date_time: '2026-10-18T20:05:00Z',
    },
  });

  const storedGame = (id: string, sleeperGameId: string) =>
    ({ id, sleeperGameId } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(seasonModel.getSeason).mockResolvedValue({ id: 's' } as never);
    vi.mocked(seasonWeekModel.getSeasonWeeksBySeason).mockResolvedValue([
      {},
    ] as never);
    vi.mocked(nflTeamModel.getNflTeams).mockResolvedValue([
      { id: 'sea', sleeperId: 'SEA' },
      { id: 'sf', sleeperId: 'SF' },
    ] as never);
    vi.mocked(nflGameModel.upsertNflGame).mockResolvedValue({} as never);
    vi.mocked(nflGameModel.deleteUnreferencedNflGames).mockResolvedValue({
      count: 0,
    });
    vi.mocked(poolGameModel.getPoolGamesByNflGameIds).mockResolvedValue([]);
    vi.mocked(poolGameModel.getPoolGamesOutsideTheirWeek).mockResolvedValue([]);
    vi.mocked(locksGameModel.getLocksGamesByNflGameIds).mockResolvedValue([]);
    vi.mocked(locksGameModel.getLocksGamesOutsideTheirWeek).mockResolvedValue(
      [],
    );
    vi.mocked(dfsSurvivorModel.getUnscoredDfsSurvivorEntries).mockResolvedValue(
      [],
    );
    vi.mocked(
      qbOptionModel.getUnscoredQBStreamingWeekOptions,
    ).mockResolvedValue([]);
    vi.mocked(parlayLineModel.getNflGamesWithParlayLines).mockResolvedValue([]);
  });

  it('moves parlay lines to the game Sleeper reissued, so saved parlays keep their legs', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('reissued', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-new',
        sleeperGameId: 'reissued',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
      {
        id: 'game-old',
        sleeperGameId: 'old',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
    ] as never);
    vi.mocked(parlayLineModel.getNflGamesWithParlayLines).mockResolvedValue([
      { id: 'game-old', week: 6, homeTeamId: 'sea', awayTeamId: 'sf' },
    ]);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(parlayLineModel.moveParlayLinesToGame).toHaveBeenCalledWith(
      'game-old',
      'game-new',
    );
    expect(nflGameModel.deleteUnreferencedNflGames).toHaveBeenCalledWith([
      'game-old',
    ]);
  });

  it('keeps parlay lines on a stale game with no reissue, for Score Week to void', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('other', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-other',
        sleeperGameId: 'other',
        homeTeamId: 'kc',
        awayTeamId: 'den',
      },
      {
        id: 'game-old',
        sleeperGameId: 'old',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
    ] as never);
    vi.mocked(parlayLineModel.getNflGamesWithParlayLines).mockResolvedValue([
      { id: 'game-old', week: 6, homeTeamId: 'sea', awayTeamId: 'sf' },
    ]);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(parlayLineModel.moveParlayLinesToGame).not.toHaveBeenCalled();
  });

  it('removes a game Sleeper no longer lists, and its spread pool and locks games', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('real', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      storedGame('game-real', 'real'),
      storedGame('game-extra', 'extra'),
    ] as never);
    vi.mocked(poolGameModel.getPoolGamesByNflGameIds).mockResolvedValue([
      { id: 'pool-extra' },
    ] as never);
    vi.mocked(locksGameModel.getLocksGamesByNflGameIds).mockResolvedValue([
      { id: 'locks-extra' },
    ] as never);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(poolGameModel.getPoolGamesByNflGameIds).toHaveBeenCalledWith([
      'game-extra',
    ]);
    expect(poolGameModel.deletePoolGamesWithPicks).toHaveBeenCalledWith([
      'pool-extra',
    ]);
    expect(locksGameModel.deleteLocksGamesWithPicks).toHaveBeenCalledWith([
      'locks-extra',
    ]);
    expect(nflGameModel.deleteUnreferencedNflGames).toHaveBeenCalledWith([
      'game-extra',
    ]);
  });

  it('removes spread pool and locks games whose NFL game moved to another week', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('real', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      storedGame('game-real', 'real'),
    ] as never);
    vi.mocked(poolGameModel.getPoolGamesOutsideTheirWeek).mockResolvedValue([
      { id: 'pool-moved' },
    ] as never);
    vi.mocked(locksGameModel.getLocksGamesOutsideTheirWeek).mockResolvedValue([
      { id: 'locks-moved' },
    ] as never);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(poolGameModel.deletePoolGamesWithPicks).toHaveBeenCalledWith([
      'pool-moved',
    ]);
    expect(locksGameModel.deleteLocksGamesWithPicks).toHaveBeenCalledWith([
      'locks-moved',
    ]);
    expect(nflGameModel.deleteUnreferencedNflGames).toHaveBeenCalledWith([]);
  });

  it('stores a postseason round under its own week, and makes no season week from it', async () => {
    vi.mocked(seasonWeekModel.getSeasonWeeksBySeason).mockResolvedValue([]);
    // Sleeper's client has already renumbered the Wild Card round as 19.
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [
        { ...sleeperGame('202530126', 19), status: 'complete' },
        {
          ...sleeperGame('202530100', 19),
          metadata: {
            home_team: 'TBD',
            away_team: 'SF',
            date_time: '2027-01-11T01:15:00Z',
          },
        },
      ],
    });

    await syncNflGameWeek(2026, [19]);

    expect(sleeperApi.getNflScores).toHaveBeenCalledWith(2026, 19);
    // The placeholder's TBD matches no team, so only the real game is kept.
    expect(nflGameModel.upsertNflGame).toHaveBeenCalledTimes(1);
    expect(nflGameModel.upsertNflGame).toHaveBeenCalledWith(
      expect.objectContaining({
        sleeperGameId: '202530126',
        week: 19,
        year: 2026,
        status: 'complete',
      }),
    );
    expect(seasonWeekModel.createSeasonWeek).not.toHaveBeenCalled();
  });

  it('leaves a week alone when Sleeper returns no games for it', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({ scores: [] });

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(nflGameModel.getWeekNflGames).not.toHaveBeenCalled();
    expect(nflGameModel.deleteUnreferencedNflGames).toHaveBeenCalledWith([]);
  });

  it('removes nothing unless asked, as on the scheduled score sync', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('real', 6)],
    });

    await syncNflGameWeek(2026, [6]);

    expect(nflGameModel.getWeekNflGames).not.toHaveBeenCalled();
    expect(poolGameModel.deletePoolGamesWithPicks).not.toHaveBeenCalled();
    expect(locksGameModel.deleteLocksGamesWithPicks).not.toHaveBeenCalled();
    expect(
      dfsSurvivorModel.getUnscoredDfsSurvivorEntries,
    ).not.toHaveBeenCalled();
    expect(
      qbOptionModel.getUnscoredQBStreamingWeekOptions,
    ).not.toHaveBeenCalled();
    expect(nflGameModel.deleteUnreferencedNflGames).not.toHaveBeenCalled();
  });

  it('moves DFS Survivor and QB Streaming picks off a dropped game', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('real', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-real',
        sleeperGameId: 'real',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
      {
        id: 'game-extra',
        sleeperGameId: 'extra',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
    ] as never);
    vi.mocked(dfsSurvivorModel.getUnscoredDfsSurvivorEntries).mockResolvedValue(
      [
        {
          id: 'entry-on-extra',
          week: 6,
          nflGameId: 'game-extra',
          nflGame: { year: 2026, week: 6 },
          player: { currentNFLTeamId: 'sea' },
        },
        {
          id: 'entry-on-real',
          week: 6,
          nflGameId: 'game-real',
          nflGame: { year: 2026, week: 6 },
          player: { currentNFLTeamId: 'sf' },
        },
      ] as never,
    );
    vi.mocked(
      qbOptionModel.getUnscoredQBStreamingWeekOptions,
    ).mockResolvedValue([
      {
        id: 'option-no-game',
        nflGameId: 'game-extra',
        qbStreamingWeek: { year: 2026, week: 6 },
        nflGame: { year: 2026, week: 6 },
        player: { currentNFLTeamId: 'bye-team' },
      },
    ] as never);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(dfsSurvivorModel.updateDfsSurvivorEntryGame).toHaveBeenCalledTimes(
      1,
    );
    expect(dfsSurvivorModel.updateDfsSurvivorEntryGame).toHaveBeenCalledWith(
      'entry-on-extra',
      'game-real',
    );
    expect(dfsSurvivorModel.deleteDfsSurvivorEntries).toHaveBeenCalledWith([]);
    expect(
      qbOptionModel.updateQBStreamingWeekOptionGame,
    ).not.toHaveBeenCalled();
    expect(qbOptionModel.deleteQBStreamingWeekOptions).toHaveBeenCalledWith([
      'option-no-game',
    ]);
    expect(nflGameModel.deleteUnreferencedNflGames).toHaveBeenCalledWith([
      'game-extra',
    ]);
  });

  it('moves a QB Streaming option whose game moved to another week', async () => {
    vi.mocked(sleeperApi.getNflScores).mockResolvedValue({
      scores: [sleeperGame('real', 6)],
    });
    vi.mocked(nflGameModel.getWeekNflGames).mockResolvedValue([
      {
        id: 'game-real',
        sleeperGameId: 'real',
        homeTeamId: 'sea',
        awayTeamId: 'sf',
      },
    ] as never);
    vi.mocked(
      qbOptionModel.getUnscoredQBStreamingWeekOptions,
    ).mockResolvedValue([
      {
        id: 'option-moved',
        nflGameId: 'game-moved',
        qbStreamingWeek: { year: 2026, week: 6 },
        nflGame: { year: 2026, week: 7 },
        player: { currentNFLTeamId: 'sf' },
      },
    ] as never);

    await syncNflGameWeek(2026, [6], { removeStaleGames: true });

    expect(qbOptionModel.updateQBStreamingWeekOptionGame).toHaveBeenCalledWith(
      'option-moved',
      'game-real',
    );
  });
});
