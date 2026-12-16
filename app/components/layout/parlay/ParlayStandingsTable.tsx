import LeaderboardTable from '~/components/layout/leaderboard/LeaderboardTable';
import { ProfileLink } from '~/components/ui/profile-link';
import { formatAmerican } from '~/libs/parlay/odds';
import type { HitRow } from '~/libs/parlay/standings';

type ParlayLeaderboardRow = HitRow & { member: string; week: string };

/**
 * A board's hits, longest first, in the leaderboard every game shares. Every
 * hit is its own row, so one member can hold several places.
 */
export default function ParlayStandingsTable({
  rows,
}: {
  rows: ParlayLeaderboardRow[];
}) {
  // Five short columns: held together rather than spread across the page.
  return (
    <div className='max-w-2xl'>
      <LeaderboardTable
        nameHeading='Member'
        valueHeadings={['Odds', 'Week', 'Legs']}
        emptyMessage='No parlays have hit yet.'
        entries={rows.map(row => ({
          id: row.parlayId,
          rank: row.rank,
          name: <ProfileLink userId={row.userId}>{row.member}</ProfileLink>,
          values: [
            <span key='odds' className='font-semibold'>
              {formatAmerican(row.americanOdds)}
            </span>,
            <span key='week' className='whitespace-nowrap'>
              {row.week}
            </span>,
            row.legs,
          ],
        }))}
      />
    </div>
  );
}
