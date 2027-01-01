import { loader } from './games.omni.$year.qualifying-points.($sportId)';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { expect, it, vi } from 'vitest';
import * as playerModel from '~/models/omniplayer.server';
import * as seasonModel from '~/models/omniseason.server';
import * as eventModel from '~/models/omnisportevent.server';

vi.mock('~/models/omniplayer.server');
vi.mock('~/models/omniseason.server');
vi.mock('~/models/omnisportevent.server');

const sport = { id: 'golf', name: 'Golf' };

it('ranks by total points, with ties sharing a rank in name order', async () => {
  vi.mocked(seasonModel.getOmniSeason).mockResolvedValue({
    id: 'season',
  } as never);
  vi.mocked(playerModel.getPlayersAndAssociatedPick).mockResolvedValue(
    ['Dee', 'Cat', 'Bob', 'Ann'].map(name => ({
      id: name.toLowerCase(),
      displayName: name,
    })) as never,
  );
  const event = (points: Record<string, number>) => ({
    sportId: sport.id,
    sport,
    omniSportEventPoints: Object.entries(points).map(([playerId, points]) => ({
      playerId,
      points,
    })),
  });
  vi.mocked(eventModel.getOmniSportEvents).mockResolvedValue([
    event({ dee: 5, cat: 10, bob: 20 }),
    event({ cat: 10, ann: 30 }),
  ] as never);

  const { pointsLeaderboard } = await loader({
    request: new Request('http://test/games/omni/2026/qualifying-points'),
    params: { year: '2026' },
    context: {},
  } as LoaderFunctionArgs);

  expect(
    pointsLeaderboard.map(row => [row.rank, row.player.displayName]),
  ).toEqual([
    [1, 'Ann'],
    [2, 'Bob'],
    [2, 'Cat'],
    [4, 'Dee'],
  ]);
});
