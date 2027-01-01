import { loader as weekLoader } from './games.spread-pool.standings.$year.$week';
import { loader as seasonLoader } from './games.spread-pool.standings.$year._index';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { expect, it, vi } from 'vitest';
import * as picksModel from '~/models/poolgamepicks.server';
import * as weekModel from '~/models/poolweek.server';
import * as missedModel from '~/models/poolweekmissed.server';
import * as yearsModel from '~/models/profile/sideGameSeasons.server';
import * as seasonModel from '~/models/season.server';
import * as userModel from '~/models/user.server';

vi.mock('~/models/poolgamepicks.server');
vi.mock('~/models/poolweek.server');
vi.mock('~/models/poolweekmissed.server');
vi.mock('~/models/profile/sideGameSeasons.server');
vi.mock('~/models/season.server');
vi.mock('~/models/user.server');

const total = (userId: string, resultWonLoss: number | null) => ({
  userId,
  _sum: { amountBet: 0, resultWonLoss },
});

it.each([
  ['week', weekLoader],
  ['season', seasonLoader],
])('%s standings rank a null total as 0', async (_name, loader) => {
  vi.mocked(weekModel.getPoolWeekByYearAndWeek).mockResolvedValue({
    id: 'week',
  } as never);
  vi.mocked(weekModel.getPoolWeeksByYear).mockResolvedValue([]);
  vi.mocked(yearsModel.sideGameYears).mockResolvedValue([2026]);
  vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
    year: 2026,
  } as never);
  vi.mocked(userModel.getUsersByIds).mockResolvedValue([]);
  vi.mocked(picksModel.getPoolGamesPicksByPoolWeek).mockResolvedValue([]);
  // The order the database gives: nulls come first when sorting down. The
  // missed week then makes the page sort them again.
  const totals = [
    total('unscored', null),
    total('winner', 30),
    total('even', 0),
    total('loser', -10),
  ];
  vi.mocked(picksModel.getPoolGamePicksWonLoss).mockResolvedValue(
    structuredClone(totals) as never,
  );
  vi.mocked(picksModel.getPoolGamePicksWonLossWeek).mockResolvedValue(
    structuredClone(totals) as never,
  );
  const missed = [total('absent', -20)];
  vi.mocked(missedModel.getPoolWeekMissedTotalByUserAndYear).mockResolvedValue(
    missed as never,
  );
  vi.mocked(
    missedModel.getPoolWeekMissedTotalByUserAndYearAndWeek,
  ).mockResolvedValue(missed as never);

  const response = await loader({
    request: new Request('http://test/games/spread-pool/standings'),
    params: { year: '2026', week: '3' },
    context: {},
  } as LoaderFunctionArgs);
  const { standings } = await response.json();

  expect(
    standings
      .filter((row: { userId: string }) => row.userId !== 'absent')
      .map((row: { userId: string; rank: number }) => [row.userId, row.rank]),
  ).toEqual([
    ['winner', 1],
    ['unscored', 2],
    ['even', 2],
    ['loser', 4],
  ]);
});
