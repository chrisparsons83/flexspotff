import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson } from 'remix-typedjson';
import { parlayBoard } from '~/libs/parlay/standings.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Playoffs' };

export { default } from './games.parlay-challenge.standings.$year._index';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const year = Number(params.year);
  if (!Number.isInteger(year)) {
    throw new Response('No such season', { status: 404 });
  }
  return typedjson(await parlayBoard(year, 'playoffs'));
};
