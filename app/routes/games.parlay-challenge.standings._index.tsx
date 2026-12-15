import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson } from 'remix-typedjson';
import {
  currentParlayPhase,
  parlayBoard,
} from '~/libs/parlay/standings.server';
import { getCurrentSeason } from '~/models/season.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Standings' };

export { default } from './games.parlay-challenge.standings.$year._index';

/**
 * This season's board at the address without a year: the playoffs once they
 * have started, the regular season until then.
 */
export const loader = async (_args: LoaderFunctionArgs) => {
  const season = await getCurrentSeason();
  if (!season) throw new Response('No season set up yet', { status: 404 });
  return typedjson(
    await parlayBoard(season.year, await currentParlayPhase(season.year)),
  );
};
