import { loader as dfsWeek } from './games.dfs-survivor.standings.$year.$week';
import { loader as dfsSeason } from './games.dfs-survivor.standings.$year._index';
import { loader as fSquaredSeason } from './games.f-squared.standings.$year';
import { loader as locksWeek } from './games.locks-challenge.standings.$year.$week';
import { loader as locksSeason } from './games.locks-challenge.standings.$year._index';
import { loader as parlayWeek } from './games.parlay-challenge.standings.$year.$week';
import { loader as parlaySeason } from './games.parlay-challenge.standings.$year._index';
import { loader as qbWeek } from './games.qb-streaming.standings.$year.$week';
import { loader as qbSeason } from './games.qb-streaming.standings.$year._index';
import { loader as poolWeek } from './games.spread-pool.standings.$year.$week';
import { loader as poolSeason } from './games.spread-pool.standings.$year._index';
import { loader as leaderboardWeek } from './leagues.leaderboard.$year.$week';
import { loader as leaderboardSeason } from './leagues.leaderboard.$year._index';
import { loader as leagueStandings } from './leagues.standings.($year)';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/services/auth.server', () => ({
  requireUser: vi.fn().mockResolvedValue({ id: 'viewer' }),
}));
vi.mock('~/models/season.server', () => ({
  getCurrentSeason: vi.fn().mockResolvedValue({ year: 2026 }),
  requireCurrentSeason: vi.fn().mockResolvedValue({ year: 2026 }),
}));
// Nothing here should get as far as a query.
vi.mock('~/db.server', () => ({ prisma: {} }));

const statusFor = async (loader: unknown, params: Record<string, string>) => {
  const run = loader as (args: LoaderFunctionArgs) => Promise<Response>;
  const response = await run({
    request: new Request('http://test/standings'),
    params,
    context: {},
  }).catch((error: unknown) => error);
  return (response as Response).status;
};

describe('standings addresses', () => {
  it.each([
    ['DFS Survivor', dfsSeason],
    ['F²', fSquaredSeason],
    ['Locks Challenge', locksSeason],
    ['Parlay Challenge', parlaySeason],
    ['QB Streaming', qbSeason],
    ['Spread Pool', poolSeason],
    ['league leaderboard', leaderboardSeason],
    ['league standings', leagueStandings],
  ])('%s is a 404 for a bad year', async (_name, loader) => {
    expect(await statusFor(loader, { year: 'abc' })).toBe(404);
    expect(await statusFor(loader, { year: '2026.5' })).toBe(404);
  });

  it.each([
    ['DFS Survivor', dfsWeek],
    ['Locks Challenge', locksWeek],
    ['Parlay Challenge', parlayWeek],
    ['QB Streaming', qbWeek],
    ['Spread Pool', poolWeek],
    ['league leaderboard', leaderboardWeek],
  ])('%s is a 404 for a bad year or week', async (_name, loader) => {
    expect(await statusFor(loader, { year: 'abc', week: '3' })).toBe(404);
    expect(await statusFor(loader, { year: '2026', week: 'abc' })).toBe(404);
    expect(await statusFor(loader, { year: '2026', week: '3.5' })).toBe(404);
  });
});
