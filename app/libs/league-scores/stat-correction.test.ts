import { syncLeagueScores } from './sync.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as sleeperApi from '~/libs/sleeper/api.server';
import * as leagueModel from '~/models/league.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as seasonModel from '~/models/season.server';
import * as teamGameModel from '~/models/teamgame.server';

vi.mock('~/libs/sleeper/api.server');
vi.mock('~/models/league.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/season.server');
vi.mock('~/models/teamgame.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

describe('syncLeagueScores stat corrections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(nflGameModel.getCurrentNflWeek).mockResolvedValue(5);
    vi.mocked(nflGameModel.getLiveNflWeeks).mockResolvedValue(new Set());
    vi.mocked(leagueModel.getLeaguesByYear).mockResolvedValue([
      {
        id: 'league-1',
        year: 2026,
        sleeperLeagueId: 'sleeper-1',
        playoffWeekStart: 15,
        teams: [{ id: 'team-1', leagueId: 'league-1', rosterId: 1 }],
      },
    ] as never);

    // Sleeper's current value for week 4 is a stat correction away from what is
    // stored in TeamGame.
    vi.mocked(sleeperApi.getLeagueMatchups).mockImplementation(
      async (_leagueId, week) =>
        [
          {
            roster_id: 1,
            matchup_id: 1,
            points: week === 4 ? 145.6 : 120.2,
            starters: ['p1'],
            starters_points: [11],
          },
        ] as never,
    );
    vi.mocked(teamGameModel.getTeamGamesByYearAndWeek).mockImplementation(
      async (_year, week) =>
        (week === 4
          ? [{ id: 'team-game-4', teamId: 'team-1', week: 4 }]
          : []) as never,
    );
    vi.mocked(teamGameModel.updateTeamGame).mockResolvedValue({} as never);
    vi.mocked(teamGameModel.createTeamGame).mockResolvedValue({} as never);
  });

  it("overwrites a stale TeamGame with Sleeper's current points", async () => {
    const result = await syncLeagueScores();

    expect(result.weeksSynced).toEqual([4, 5]);
    expect(teamGameModel.updateTeamGame).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'team-game-4',
        week: 4,
        pointsScored: 145.6,
        startingPlayerPoints: [11],
      }),
    );
  });
});
