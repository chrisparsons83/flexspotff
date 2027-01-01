import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import EntryWeeks from '~/components/layout/games/EntryWeeks';
import { weekLabel } from '~/libs/parlay/standings';
import { getParlayWeeksByYear } from '~/models/parlayweek.server';
import { requireCurrentSeason } from '~/models/season.server';
import { requireUser } from '~/services/auth.server';

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireUser(request);

  const currentSeason = await requireCurrentSeason();

  const parlayWeeks = await getParlayWeeksByYear(currentSeason.year);

  return typedjson({
    parlayWeeks,
  });
};

export default function ParlayChallengeEntryWeeks() {
  const { parlayWeeks } = useTypedLoaderData<typeof loader>();

  return (
    <EntryWeeks
      weeks={parlayWeeks.map(parlayWeek => ({
        id: parlayWeek.id,
        week: parlayWeek.weekNumber,
        label: weekLabel(parlayWeek.weekNumber),
        status: parlayWeek.isWeekScored
          ? 'Scored'
          : parlayWeek.isOpen
          ? 'Open'
          : 'Not open yet',
      }))}
    />
  );
}
