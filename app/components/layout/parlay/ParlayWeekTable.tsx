import { ParlayLegList, RESULT } from './ParlayCard';
import type { ParlayLegView } from './types';
import LeaderboardTable from '~/components/layout/leaderboard/LeaderboardTable';
import { ProfileLink } from '~/components/ui/profile-link';
import {
  type ParlayResult,
  decimalToAmerican,
  formatAmerican,
  formatParlayOdds,
  gradeParlay,
} from '~/libs/parlay/odds';
import { cn } from '~/utils';

export type ParlayWeekRow = {
  id: string;
  userId: string;
  member: string;
  slot: number;
  legs: ParlayLegView[];
};

const ORDER: Record<ParlayResult, number> = {
  WON: 0,
  PENDING: 1,
  LOST: 2,
  VOID: 3,
};

/**
 * A week's parlays, the way the other games list a week's picks: a row per
 * parlay with its odds and how it went, opening to its legs. Hits come first,
 * longest odds on top.
 */
export default function ParlayWeekTable({ rows }: { rows: ParlayWeekRow[] }) {
  const graded = rows
    .map(row => ({
      ...row,
      ...gradeParlay(
        row.legs.map(leg => ({ ...leg, result: leg.result ?? 'PENDING' })),
      ),
    }))
    .sort(
      (a, b) =>
        ORDER[a.result] - ORDER[b.result] || b.decimalOdds - a.decimalOdds,
    );

  return (
    <LeaderboardTable
      nameHeading='Member'
      valueHeadings={['Parlay', 'Odds', 'Legs', 'Result']}
      emptyMessage='No parlays to show yet.'
      entries={graded.map((row, index) => ({
        id: row.id,
        rank: index + 1,
        name: <ProfileLink userId={row.userId}>{row.member}</ProfileLink>,
        values: [
          row.slot,
          <span key='odds' className='font-semibold'>
            {row.result === 'VOID'
              ? formatParlayOdds(row.legs)
              : formatAmerican(decimalToAmerican(row.decimalOdds))}
          </span>,
          row.legs.length,
          <span
            key='result'
            className={cn('font-semibold', RESULT[row.result].className)}
          >
            {RESULT[row.result].label}
          </span>,
        ],
        details: <ParlayLegList legs={row.legs} className='max-w-xl' />,
      }))}
    />
  );
}
