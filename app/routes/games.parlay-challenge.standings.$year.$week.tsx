import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import StandingsSection from '~/components/layout/games/StandingsSection';
import ParlayCard from '~/components/layout/parlay/ParlayCard';
import { legView } from '~/components/layout/parlay/views';
import { EmptyState } from '~/components/ui/empty-state';
import { weekLabel } from '~/libs/parlay/standings';
import { getParlayYears, getParlaysByWeek } from '~/models/parlay.server';
import {
  getParlayWeekByYearAndWeek,
  getParlayWeeksByYear,
} from '~/models/parlayweek.server';
import type { RouteHandle } from '~/utils/route-handle';
import { getCurrentTime } from '~/utils/time';

export const handle: RouteHandle = {
  title: ({ params }) => weekLabel(Number(params.week)),
};

const RESULT_ORDER = { WON: 0, PENDING: 1, LOST: 2, VOID: 3 } as const;

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const year = Number(params.year);
  const weekNumber = Number(params.week);

  const parlayWeek = await getParlayWeekByYearAndWeek(year, weekNumber);
  // A week an admin has not opened does not exist as far as members can tell.
  if (!parlayWeek || !parlayWeek.isOpen) {
    throw new Response('No such week', { status: 404 });
  }

  const now = getCurrentTime();
  const [parlays, weeks, years] = await Promise.all([
    getParlaysByWeek(parlayWeek.id),
    getParlayWeeksByYear(year),
    getParlayYears(),
  ]);

  // A parlay is public once its first leg has kicked off: from then on it
  // cannot change, so showing it gives nothing away.
  const visible = parlays
    .filter(parlay => parlay.locksAt <= now)
    .sort(
      (a, b) =>
        RESULT_ORDER[a.result] - RESULT_ORDER[b.result] ||
        b.decimalOdds - a.decimalOdds,
    );

  return typedjson({
    year,
    weekNumber,
    years,
    weeks: weeks.filter(week => week.isOpen).map(week => week.weekNumber),
    hidden: parlays.length - visible.length,
    parlays: visible.map(parlay => ({
      id: parlay.id,
      title: `${parlay.user.discordName}, Parlay ${parlay.slot}`,
      legs: parlay.legs.flatMap(leg => legView(leg.line) ?? []),
    })),
  });
};

export default function ParlayChallengeWeek() {
  const { year, weekNumber, years, weeks, hidden, parlays } =
    useTypedLoaderData<typeof loader>();

  return (
    <StandingsSection
      base='/games/parlay-challenge/standings'
      year={year}
      week={weekNumber}
      years={years}
      weeks={weeks}
      weekLabel={weekLabel}
      description={
        hidden > 0
          ? `${hidden} ${
              hidden === 1 ? 'parlay is' : 'parlays are'
            } hidden until their first game kicks off.`
          : undefined
      }
    >
      {parlays.length === 0 ? (
        <EmptyState title='No parlays to show yet'>
          Each parlay shows here once its first game kicks off.
        </EmptyState>
      ) : (
        <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
          {parlays.map(parlay => (
            <ParlayCard
              key={parlay.id}
              title={parlay.title}
              legs={parlay.legs}
            />
          ))}
        </div>
      )}
    </StandingsSection>
  );
}
