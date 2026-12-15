import { getNflScores, getWeeklyStats } from './api.server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { graphQLClient } from '~/services/sleeperGraphql.server';

/** Two of Sleeper's 2025 Wild Card answers: a real game and a placeholder. */
const WILD_CARD = {
  scores: [
    {
      game_id: '202530105',
      week: 1,
      status: 'complete',
      metadata: {
        away_team: 'LAR',
        home_team: 'CAR',
        away_score: 34,
        home_score: 31,
        date_time: '2026-01-10T21:30:00+00:00',
      },
    },
    {
      game_id: '202530100',
      week: 1,
      status: 'canceled',
      metadata: {
        away_team: 'HOU',
        home_team: 'TBD',
        away_score: null,
        home_score: null,
        date_time: '2026-01-13T01:15:00+00:00',
      },
    },
  ],
};

describe('postseason weeks', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('asks Sleeper for week 19 as postseason week 1, and numbers the games 19', async () => {
    const request = vi
      .spyOn(graphQLClient, 'request')
      .mockResolvedValue(WILD_CARD);

    const { scores } = await getNflScores(2025, 19);

    const query = String(request.mock.calls[0][0]);
    expect(query).toContain('season_type: "post"');
    expect(query).toContain('week: 1)');
    // The placeholder for a matchup not set yet is left out.
    expect(scores.map(game => [game.game_id, game.week])).toEqual([
      ['202530105', 19],
    ]);
  });

  it('leaves regular season weeks as they were', async () => {
    const request = vi
      .spyOn(graphQLClient, 'request')
      .mockResolvedValue({ scores: [] });

    await getNflScores(2026, 6);

    const query = String(request.mock.calls[0][0]);
    expect(query).toContain('season_type: "regular"');
    expect(query).toContain('week: 6)');
  });

  it('reads postseason stats from the post path', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    } as Response);
    globalThis.fetch = fetchSpy;

    await getWeeklyStats(2025, 22);
    await getWeeklyStats(2026, 6);

    expect(fetchSpy.mock.calls.map(call => call[0])).toEqual([
      'https://api.sleeper.app/v1/stats/nfl/post/2025/4',
      'https://api.sleeper.app/v1/stats/nfl/regular/2026/6',
    ]);
  });
});
