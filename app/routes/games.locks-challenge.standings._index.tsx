import { loader as yearLoader } from './games.locks-challenge.standings.$year._index';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { requireCurrentSeason } from '~/models/season.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Standings' };

export { default } from './games.locks-challenge.standings.$year._index';

/** This season's standings, at the address without a year. */
export const loader = async (args: LoaderFunctionArgs) => {
  const season = await requireCurrentSeason();
  return yearLoader({
    ...args,
    params: { ...args.params, year: String(season.year) },
  });
};
