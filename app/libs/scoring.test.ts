import { syncCurrentWeekScores } from './scoring.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bestBallSync from '~/libs/best-ball/sync.server';
import * as d12Sync from '~/libs/d12-sync.server';
import * as playerWeekScores from '~/libs/dfs-survivor/player-week-scores.server';
import * as guillotineSync from '~/libs/guillotine/sync.server';
import * as syncs from '~/libs/syncs.server';
import * as d12SeasonModel from '~/models/d12season.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as nflTeamModel from '~/models/nflteam.server';
import * as seasonModel from '~/models/season.server';

vi.mock('~/libs/syncs.server');
vi.mock('~/libs/best-ball/sync.server');
vi.mock('~/libs/d12-sync.server');
vi.mock('~/libs/dfs-survivor/player-week-scores.server');
vi.mock('~/libs/guillotine/sync.server');
vi.mock('~/models/d12season.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/nflteam.server');
vi.mock('~/models/season.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

const setActiveGames = (count: number) =>
  vi.mocked(nflGameModel.getActiveNflGames).mockResolvedValue({
    _count: { id: count },
  } as never);

/** Stored games that have not started, by kickoff time. */
const setPreGameKickoffs = (...kickoffs: string[]) =>
  vi
    .mocked(nflGameModel.getPreGameNflGames)
    .mockResolvedValue(kickoffs.map(iso => ({ gameStartTime: new Date(iso) })));

const setNow = (iso: string) => vi.setSystemTime(new Date(iso));

describe('syncCurrentWeekScores', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'] });
    // The monitor's run in the first five minutes of the hour, while quiet.
    setNow('2026-11-03T15:02:00Z');
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(syncs.getNflState).mockResolvedValue({
      display_week: 3,
    } as never);
    vi.mocked(nflTeamModel.createNflTeams).mockResolvedValue({} as never);
    vi.mocked(syncs.syncNflGameWeek).mockResolvedValue({
      listedGameIds: new Set(),
    });
    vi.mocked(syncs.syncSleeperWeeklyScores).mockResolvedValue(undefined);
    vi.mocked(d12Sync.syncD12Week).mockResolvedValue([]);
    vi.mocked(bestBallSync.syncActiveBestBallLeagues).mockResolvedValue([]);
    vi.mocked(guillotineSync.syncActiveGuillotineLeagues).mockResolvedValue([]);
    vi.mocked(playerWeekScores.syncPlayerWeekPoints).mockResolvedValue({
      year: 2026,
      week: 3,
      playersWritten: 0,
    });
    vi.mocked(d12SeasonModel.getD12SeasonByYear).mockResolvedValue({
      id: 'season-1',
    } as never);
    setActiveGames(0);
    setPreGameKickoffs();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('bails out when there is no current season', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue(null);

    const report = await syncCurrentWeekScores();

    expect(report.synced).toBe(false);
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalled();
  });

  it('syncs the NFL state on the first run of the hour while quiet, but leaves scores alone', async () => {
    const report = await syncCurrentWeekScores();

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [3]);
    expect(syncs.syncSleeperWeeklyScores).not.toHaveBeenCalled();
    expect(d12Sync.syncD12Week).not.toHaveBeenCalled();
    expect(guillotineSync.syncActiveGuillotineLeagues).not.toHaveBeenCalled();
    expect(playerWeekScores.syncPlayerWeekPoints).not.toHaveBeenCalled();
    expect(report.scoresResynced).toBe(false);
    expect(report.message).toContain('left alone');
  });

  it('waits without calling Sleeper between hourly checks when no game is due', async () => {
    setNow('2026-11-03T15:07:00Z');
    setPreGameKickoffs('2026-11-03T15:23:00Z');

    const report = await syncCurrentWeekScores();

    expect(syncs.getNflState).not.toHaveBeenCalled();
    expect(nflTeamModel.createNflTeams).not.toHaveBeenCalled();
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalled();
    expect(syncs.syncSleeperWeeklyScores).not.toHaveBeenCalled();
    expect(d12Sync.syncD12Week).not.toHaveBeenCalled();
    expect(guillotineSync.syncActiveGuillotineLeagues).not.toHaveBeenCalled();
    expect(playerWeekScores.syncPlayerWeekPoints).not.toHaveBeenCalled();
    expect(report.synced).toBe(true);
    expect(report.scoresResynced).toBe(false);
    expect(report.message).toMatch(/waited/i);
  });

  it('syncs every run when a stored kickoff is due within 15 minutes', async () => {
    setNow('2026-11-03T15:07:00Z');
    setPreGameKickoffs('2026-11-03T15:22:00Z');

    await syncCurrentWeekScores();

    expect(syncs.getNflState).toHaveBeenCalled();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [3]);
  });

  it('syncs every run when a stored game is past kickoff but not in progress', async () => {
    setNow('2026-11-03T15:07:00Z');
    setPreGameKickoffs('2026-11-03T15:05:00Z');

    await syncCurrentWeekScores();

    expect(syncs.getNflState).toHaveBeenCalled();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [3]);
  });

  it('syncs a kickoff exactly 15 minutes away but waits at 16', async () => {
    setNow('2026-11-03T15:07:00Z');
    setPreGameKickoffs('2026-11-03T15:22:00Z');
    await syncCurrentWeekScores();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledTimes(1);

    setPreGameKickoffs('2026-11-03T15:23:00Z');
    await syncCurrentWeekScores();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledTimes(1);
  });

  it('treats minute 4 as the hourly check and minute 5 as between checks', async () => {
    setNow('2026-11-03T15:04:59Z');
    await syncCurrentWeekScores();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledTimes(1);

    setNow('2026-11-03T15:05:00Z');
    await syncCurrentWeekScores();
    expect(syncs.syncNflGameWeek).toHaveBeenCalledTimes(1);
  });

  // Leagues and D12 have to move together - the whole point of one orchestrator.
  it('resyncs both league and D12 scores while games are in progress', async () => {
    setActiveGames(2);

    const report = await syncCurrentWeekScores();

    expect(syncs.syncSleeperWeeklyScores).toHaveBeenCalledWith(2026, 3);
    expect(d12Sync.syncD12Week).toHaveBeenCalledWith(2026, 3, 'live');
    expect(guillotineSync.syncActiveGuillotineLeagues).toHaveBeenCalledWith(
      2026,
      { trigger: 'monitor' },
    );
    expect(bestBallSync.syncActiveBestBallLeagues).toHaveBeenCalledWith(2026, {
      trigger: 'monitor',
    });
    expect(report.scoresResynced).toBe(true);
  });

  it('syncs as before while a game is in progress, even between hourly checks', async () => {
    setNow('2026-11-03T15:07:00Z');
    setActiveGames(1);

    const report = await syncCurrentWeekScores();

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [3]);
    expect(syncs.syncSleeperWeeklyScores).toHaveBeenCalledWith(2026, 3);
    expect(report.scoresResynced).toBe(true);
  });

  // A game that finished between runs was in progress when the run started, so
  // it must resync even though no game is in progress once Sleeper answers.
  it("records the final score of the day's last game", async () => {
    setNow('2026-11-03T15:07:00Z');
    vi.mocked(nflGameModel.getActiveNflGames)
      .mockResolvedValueOnce({ _count: { id: 1 } } as never)
      .mockResolvedValueOnce({ _count: { id: 0 } } as never);

    const report = await syncCurrentWeekScores();

    expect(syncs.syncNflGameWeek).toHaveBeenCalledWith(2026, [3]);
    expect(syncs.syncSleeperWeeklyScores).toHaveBeenCalledWith(2026, 3);
    expect(report.gamesInProgressBefore).toBe(1);
    expect(report.gamesInProgressAfter).toBe(0);
    expect(report.scoresResynced).toBe(true);
  });

  // An admin pressing "resync" on a quiet Tuesday means it, usually to rewrite a
  // week older than the current and previous ones the hourly sync covers.
  it('resyncs on request even with no game in progress', async () => {
    setNow('2026-11-03T15:07:00Z');

    const report = await syncCurrentWeekScores({ force: true });

    expect(syncs.getNflState).toHaveBeenCalled();
    expect(syncs.syncSleeperWeeklyScores).toHaveBeenCalledWith(2026, 3);
    expect(d12Sync.syncD12Week).toHaveBeenCalledWith(2026, 3, 'admin');
    // So guillotine leagues get a Full Sync rather than a Live-Week Sync.
    expect(guillotineSync.syncActiveGuillotineLeagues).toHaveBeenCalledWith(
      2026,
      { trigger: 'admin' },
    );
    expect(bestBallSync.syncActiveBestBallLeagues).toHaveBeenCalledWith(2026, {
      trigger: 'admin',
    });
    expect(report.scoresResynced).toBe(true);
  });

  it('skips D12 for a year that never ran the game', async () => {
    vi.mocked(d12SeasonModel.getD12SeasonByYear).mockResolvedValue(null);

    const report = await syncCurrentWeekScores({ force: true });

    expect(syncs.syncSleeperWeeklyScores).toHaveBeenCalled();
    expect(d12Sync.syncD12Week).not.toHaveBeenCalled();
    expect(report.d12Errors).toEqual([]);
  });

  it('reports D12 league failures without failing the run', async () => {
    vi.mocked(d12Sync.syncD12Week).mockResolvedValue([
      '"League A" week 3: 500',
    ]);

    const report = await syncCurrentWeekScores({ force: true });

    expect(report.synced).toBe(true);
    expect(report.d12Errors).toEqual(['"League A" week 3: 500']);
  });

  it('reports a guillotine failure without failing the run', async () => {
    vi.mocked(guillotineSync.syncActiveGuillotineLeagues).mockRejectedValue(
      new Error('database is down'),
    );

    const report = await syncCurrentWeekScores({ force: true });

    expect(report.synced).toBe(true);
    expect(d12Sync.syncD12Week).toHaveBeenCalled();
    expect(report.guillotineErrors).toEqual(['database is down']);
  });

  // DFS Survivor's projected score reads these points, so they move with
  // everything else while games are on.
  it('refreshes DFS Survivor player points while games are in progress', async () => {
    setActiveGames(1);

    await syncCurrentWeekScores();

    expect(playerWeekScores.syncPlayerWeekPoints).toHaveBeenCalledWith(2026, 3);
  });

  it('reports a DFS Survivor points failure without failing the run', async () => {
    setActiveGames(1);
    vi.mocked(playerWeekScores.syncPlayerWeekPoints).mockRejectedValue(
      new Error('Sleeper is down'),
    );

    const report = await syncCurrentWeekScores();

    expect(report.synced).toBe(true);
    expect(report.dfsSurvivorError).toBe('Sleeper is down');
  });
});
