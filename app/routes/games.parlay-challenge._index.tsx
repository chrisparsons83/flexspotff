import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import ThisWeek from '~/components/layout/games/ThisWeek';
import ParlayStandingsTable from '~/components/layout/parlay/ParlayStandingsTable';
import { Section } from '~/components/ui/section';
import { parlaysForWeek } from '~/libs/parlay/slip';
import { PHASE_LABEL, weekLabel } from '~/libs/parlay/standings';
import {
  currentParlayPhase,
  parlayLeaderboard,
} from '~/libs/parlay/standings.server';
import { getParlaysByUserAndWeek } from '~/models/parlay.server';
import { getParlayWeeksByYear } from '~/models/parlayweek.server';
import { getCurrentSeason } from '~/models/season.server';
import { authenticator } from '~/services/auth.server';

/** How many of the current board's hits the overview lists. */
const LEADERS = 10;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const [season, user] = await Promise.all([
    getCurrentSeason(),
    authenticator.isAuthenticated(request),
  ]);
  if (!season) {
    return typedjson({
      year: null,
      phase: 'regular' as const,
      week: null,
      leaders: [],
      entry: null,
    });
  }

  const phase = await currentParlayPhase(season.year);
  const [weeks, board] = await Promise.all([
    getParlayWeeksByYear(season.year),
    parlayLeaderboard(season.year, phase),
  ]);
  // Newest first; the open week if there is one. A week an admin has not
  // opened is not shown to members at all.
  const week =
    weeks.find(parlayWeek => parlayWeek.isOpen && !parlayWeek.isWeekScored) ??
    weeks.find(parlayWeek => parlayWeek.isOpen) ??
    null;
  const canEnter = !!user && !!week && !week.isWeekScored;
  const mine =
    user && week && canEnter
      ? await getParlaysByUserAndWeek(user.id, week.id)
      : [];

  return typedjson({
    year: season.year,
    phase,
    week: week && {
      id: week.id,
      number: week.weekNumber,
      label: weekLabel(week.weekNumber),
      status: week.isWeekScored
        ? 'Scored.'
        : `Open for up to ${parlaysForWeek(week.weekNumber)} ${
            parlaysForWeek(week.weekNumber) === 1 ? 'parlay' : 'parlays'
          }. Each one locks when its first game kicks off.`,
      canEnter,
    },
    entry: canEnter
      ? {
          saved: mine.length > 0,
          stats: [{ label: 'Parlays', value: `${mine.length}` }],
        }
      : null,
    leaders: board.slice(0, LEADERS),
  });
};

export default function ParlayChallengeOverview() {
  const { year, phase, week, leaders, entry } =
    useTypedLoaderData<typeof loader>();

  return (
    <>
      <ThisWeek
        week={week?.number ?? null}
        status={week?.status ?? ''}
        entryHref={week?.canEnter ? `entries/${week.id}` : undefined}
        entryLabel='Your parlays'
        weekLabel={weekLabel}
        entry={entry ?? undefined}
        standingsHref={
          week && year ? `standings/${year}/${week.number}` : undefined
        }
      />
      {year && (
        <Section title={`${year} ${PHASE_LABEL[phase]} Leaders`} to='standings'>
          {leaders.length > 0 ? (
            <ParlayStandingsTable rows={leaders} />
          ) : (
            <p className='text-muted-foreground'>No parlays have hit yet.</p>
          )}
        </Section>
      )}
    </>
  );
}
