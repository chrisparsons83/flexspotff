import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import StandingsSection from '~/components/layout/games/StandingsSection';
import {
  ParlayBoardSwitch,
  ParlayBoardTable,
} from '~/components/layout/parlay/ParlayBoard';
import { PHASE_LABEL, weekLabel } from '~/libs/parlay/standings';
import { boardParam, parlayBoard } from '~/libs/parlay/standings.server';

const BASE = '/games/parlay-challenge/standings';

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const year = Number(params.year);
  if (!Number.isInteger(year)) {
    throw new Response('No such season', { status: 404 });
  }
  return typedjson(await parlayBoard(year, boardParam(request)));
};

export default function ParlayChallengeBoard() {
  const { year, phase, boards, rows, years, weeks } =
    useTypedLoaderData<typeof loader>();

  return (
    <StandingsSection
      base={BASE}
      year={year}
      years={years}
      weeks={weeks}
      weekLabel={weekLabel}
      title={`${year} ${PHASE_LABEL[phase]} Standings`}
    >
      <div className='grid gap-4'>
        <ParlayBoardSwitch
          base={BASE}
          year={year}
          phase={phase}
          boards={boards}
        />
        <ParlayBoardTable phase={phase} rows={rows} />
      </div>
    </StandingsSection>
  );
}
