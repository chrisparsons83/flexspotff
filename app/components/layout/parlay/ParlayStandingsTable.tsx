import { Table } from '~/components/ui/table';
import { formatAmerican } from '~/libs/parlay/odds';
import type { HitRow } from '~/libs/parlay/standings';

type ParlayLeaderboardRow = HitRow & { member: string; week: string };

const HEADERS = ['Rank', 'Member', 'Odds', 'Week', 'Legs'];

/**
 * A board's hits, longest first. Every hit is its own row, so one member can
 * hold several places. Week and legs fold away on a phone, where rank, name
 * and odds are what matter.
 */
export default function ParlayStandingsTable({
  rows,
  caption = 'Parlay Challenge leaderboard',
}: {
  rows: ParlayLeaderboardRow[];
  caption?: string;
}) {
  return (
    <Table
      headers={HEADERS}
      numericColumns={[0, 2, 4]}
      primaryColumns={[1, 2]}
      caption={caption}
    >
      {rows.map(row => (
        <tr key={row.parlayId}>
          <td className='text-right tabular-nums'>{row.rank}</td>
          <td className='font-semibold'>{row.member}</td>
          <td className='text-right font-semibold tabular-nums'>
            {formatAmerican(row.americanOdds)}
          </td>
          <td>{row.week}</td>
          <td className='text-right tabular-nums'>{row.legs}</td>
        </tr>
      ))}
    </Table>
  );
}
