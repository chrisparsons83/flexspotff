import { Outlet } from '@remix-run/react';
import type { RouteHandle } from '~/utils/route-handle';

/** Names the season once, for its boards and the weeks under it. */
export const handle: RouteHandle = {
  title: ({ params }) => `${params.year} Standings`,
};

export default function ParlayChallengeSeason() {
  return <Outlet />;
}
