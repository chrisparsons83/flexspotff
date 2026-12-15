import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import StandingsSection from '~/components/layout/games/StandingsSection';
import ParlayStandingsTable from '~/components/layout/parlay/ParlayStandingsTable';
import { EmptyState } from '~/components/ui/empty-state';
import { PHASE_LABEL, weekLabel } from '~/libs/parlay/standings';
import { parlayBoard } from '~/libs/parlay/standings.server';

const BASE = '/games/parlay-challenge/standings';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const year = Number(params.year);
  if (!Number.isInteger(year)) {
    throw new Response('No such season', { status: 404 });
  }
  return typedjson(await parlayBoard(year, 'regular'));
};

export default function ParlayChallengeBoard() {
  const { year, phase, rows, years, weeks } =
    useTypedLoaderData<typeof loader>();

  return (
    <StandingsSection
      base={BASE}
      year={year}
      years={years}
      weeks={weeks}
      weekLabel={weekLabel}
      title={`${year} ${PHASE_LABEL[phase]} Standings`}
      description='Every parlay that hit, longest odds first. A member can hold more than one place.'
      phases={[
        { label: PHASE_LABEL.regular, url: `${BASE}/${year}` },
        { label: PHASE_LABEL.playoffs, url: `${BASE}/${year}/playoffs` },
      ]}
    >
      {rows.length === 0 ? (
        <EmptyState title='No parlays have hit yet' />
      ) : (
        <ParlayStandingsTable rows={rows} />
      )}
    </StandingsSection>
  );
}
