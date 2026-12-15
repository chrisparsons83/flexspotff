import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import EntryWeeks from '~/components/layout/games/EntryWeeks';
import { weekLabel } from '~/libs/parlay/standings';
import { getParlayWeeksByYear } from '~/models/parlayweek.server';
import { getCurrentSeason } from '~/models/season.server';
import { authenticator } from '~/services/auth.server';

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });

  const currentSeason = await getCurrentSeason();
  if (!currentSeason) {
    throw new Response('No season set up yet', { status: 404 });
  }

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
