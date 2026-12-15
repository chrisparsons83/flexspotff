import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import { EmptyState } from '~/components/ui/empty-state';
import { Link } from '~/components/ui/link';
import { Section } from '~/components/ui/section';
import { Table } from '~/components/ui/table';
import {
  WRITEUP_GAME_KEYS,
  WRITEUP_GAMES,
  writeupPath,
} from '~/libs/writeups/games';
import { getWriteupOverview } from '~/libs/writeups/weeks.server';
import { getCurrentSeason } from '~/models/season.server';
import { authenticator, requireAdmin } from '~/services/auth.server';

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const season = await getCurrentSeason();
  return typedjson({
    weeks: season ? await getWriteupOverview(season.year) : [],
  });
};

const STATUS_LABELS = {
  notStarted: 'Not started',
  draft: 'Draft',
  posted: 'Posted',
  skipped: 'Skipped',
} as const;

export default function AdminWriteups() {
  const { weeks } = useTypedLoaderData<typeof loader>();

  return (
    <Section title='Writeups'>
      {weeks.length === 0 ? (
        <EmptyState title='No weeks to write up yet this season' />
      ) : (
        <Table
          headers={[
            'Week',
            ...WRITEUP_GAME_KEYS.map(game => WRITEUP_GAMES[game].label),
          ]}
          primaryColumns={[]}
        >
          {weeks.map(({ week, games }) => (
            <tr key={week}>
              <td className='font-semibold'>Week {week}</td>
              {WRITEUP_GAME_KEYS.map(key => {
                const cell = games.find(({ game }) => game === key);
                if (!cell) {
                  return (
                    <td key={key} className='text-muted-foreground'>
                      –
                    </td>
                  );
                }
                const status = STATUS_LABELS[cell.status];
                const detail =
                  cell.status === 'posted' && cell.postedBy
                    ? `by ${cell.postedBy}`
                    : cell.status !== 'skipped' && !cell.scored
                    ? 'Not scored yet'
                    : null;
                return (
                  <td key={key}>
                    <Link
                      to={writeupPath(key, week)}
                      aria-label={`${WRITEUP_GAMES[key].label} week ${week}: ${status}`}
                    >
                      {status}
                    </Link>
                    {detail && (
                      <div className='text-sm text-muted-foreground'>
                        {detail}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </Table>
      )}
    </Section>
  );
}
