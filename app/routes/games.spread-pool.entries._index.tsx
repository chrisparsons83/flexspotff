import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import EntryWeeks from '~/components/layout/games/EntryWeeks';
import { getPoolWeeksByYear } from '~/models/poolweek.server';
import { requireCurrentSeason } from '~/models/season.server';
import { requireUser } from '~/services/auth.server';

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireUser(request);

  const currentSeason = await requireCurrentSeason();

  const poolWeeks = await getPoolWeeksByYear(currentSeason.year);

  return typedjson({
    poolWeeks,
  });
};

export default function SpreadPoolEntries() {
  const { poolWeeks } = useTypedLoaderData<typeof loader>();

  return (
    <EntryWeeks
      weeks={poolWeeks.map(poolWeek => ({
        id: poolWeek.id,
        week: poolWeek.weekNumber,
        status: poolWeek.isWeekScored
          ? 'Scored'
          : poolWeek.isOpen
          ? 'Open'
          : 'Not open yet',
      }))}
    />
  );
}
