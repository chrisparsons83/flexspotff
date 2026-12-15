import { Outlet } from '@remix-run/react';
import GameHeader from '~/components/layout/games/GameHeader';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Parlay Challenge' };

export default function ParlayChallenge() {
  return (
    <>
      <GameHeader
        title='Parlay Challenge'
        description='Build up to three parlays a week from the lines on offer. A parlay that hits scores its odds; a miss scores nothing, however long it was.'
        tabs={{ base: '/games/parlay-challenge', history: false }}
      />
      <Outlet />
    </>
  );
}
