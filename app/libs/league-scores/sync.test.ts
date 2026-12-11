import { syncLeagueScores } from './sync.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as syncs from '~/libs/syncs.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as seasonModel from '~/models/season.server';

vi.mock('~/libs/syncs.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/season.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

describe('syncLeagueScores', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(nflGameModel.getLiveNflWeeks).mockResolvedValue(new Set());
    vi.mocked(syncs.syncSleeperWeeklyScores).mockResolvedValue(undefined);
  });

  it('syncs the previous and current NFL week', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(5);

    const result = await syncLeagueScores();

    expect(vi.mocked(syncs.syncSleeperWeeklyScores).mock.calls).toEqual([
      [2026, 4],
      [2026, 5],
    ]);
    expect(result).toEqual({ year: 2026, weeksSynced: [4, 5] });
  });

  it('never syncs week 0 in week 1', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(1);

    const result = await syncLeagueScores();

    expect(vi.mocked(syncs.syncSleeperWeeklyScores).mock.calls).toEqual([
      [2026, 1],
    ]);
    expect(result).toEqual({ year: 2026, weeksSynced: [1] });
  });

  // The live monitor rescores a week every five minutes while it is being
  // played, so this hourly job must leave that week alone.
  it('leaves a week with a game in progress to the live monitor', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(5);
    vi.mocked(nflGameModel.getLiveNflWeeks).mockResolvedValue(new Set([5]));

    const result = await syncLeagueScores();

    expect(vi.mocked(syncs.syncSleeperWeeklyScores).mock.calls).toEqual([
      [2026, 4],
    ]);
    expect(result).toEqual({ year: 2026, weeksSynced: [4] });
  });

  it('syncs nothing while both weeks are being played', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(5);
    vi.mocked(nflGameModel.getLiveNflWeeks).mockResolvedValue(new Set([4, 5]));

    const result = await syncLeagueScores();

    expect(syncs.syncSleeperWeeklyScores).not.toHaveBeenCalled();
    expect(result).toEqual({ year: 2026, weeksSynced: [] });
  });

  it('throws when there is no current season', async () => {
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue(null);

    await expect(syncLeagueScores()).rejects.toThrow('No active season');
    expect(syncs.syncSleeperWeeklyScores).not.toHaveBeenCalled();
  });

  it('throws when no NFL schedule is stored for the season', async () => {
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(null);

    await expect(syncLeagueScores()).rejects.toThrow(
      'No NFL schedule stored for 2026',
    );
    expect(syncs.syncSleeperWeeklyScores).not.toHaveBeenCalled();
  });
});
