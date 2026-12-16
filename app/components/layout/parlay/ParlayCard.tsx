import { KICKOFF_FORMAT } from './ParlayGameLines';
import type { ParlayLegView } from './types';
import { legText } from './views';
import type { ReactNode } from 'react';
import LocalDateTime from '~/components/ui/LocalDateTime';
import {
  type ParlayLegResult,
  type ParlayResult,
  decimalToAmerican,
  formatAmerican,
  formatParlayOdds,
  gradeParlay,
} from '~/libs/parlay/odds';
import { cn } from '~/utils';

export const RESULT: Record<
  ParlayResult,
  { label: string; className: string }
> = {
  WON: { label: 'Hit', className: 'text-positive' },
  LOST: { label: 'Missed', className: 'text-negative' },
  PENDING: { label: 'Live', className: 'text-muted-foreground' },
  VOID: { label: 'Void', className: 'text-muted-foreground' },
};

const LEG_RESULT: Record<
  Exclude<ParlayLegResult, 'PENDING'>,
  { label: string; className: string }
> = {
  WON: { label: 'Won', className: 'text-positive' },
  LOST: { label: 'Lost', className: 'text-negative' },
  PUSH: { label: 'Push', className: 'text-muted-foreground' },
  VOID: { label: 'Void', className: 'text-muted-foreground' },
};

type Props = {
  /** "Parlay 2", or a member's name on the week's results. */
  title: ReactNode;
  legs: ParlayLegView[];
};

/**
 * A saved parlay, leg by leg, with how each went. A hit is tinted; a miss is
 * only marked, since most parlays miss and a page of red would bury the hits.
 */
export default function ParlayCard({ title, legs }: Props) {
  const graded = gradeParlay(
    legs.map(leg => ({ ...leg, result: leg.result ?? 'PENDING' })),
  );
  const result = RESULT[graded.result];
  const builtOdds = formatParlayOdds(legs);
  const odds =
    graded.result === 'VOID'
      ? builtOdds
      : formatAmerican(decimalToAmerican(graded.decimalOdds));
  const dropped = legs.filter(
    leg => leg.result === 'PUSH' || leg.result === 'VOID',
  ).length;

  return (
    <article
      className={cn(
        'border border-border bg-card',
        graded.result === 'WON' && 'border-positive bg-positive/15',
        graded.result === 'LOST' && 'border-negative/60 bg-negative/10',
      )}
    >
      <header className='flex items-end justify-between gap-4 px-4 pb-3 pt-4'>
        <div>
          <h3 className='font-semibold'>{title}</h3>
          <p className={cn('text-sm font-semibold', result.className)}>
            {result.label}
          </p>
        </div>
        <div
          className={cn(
            'text-2xl font-extrabold tabular-nums',
            graded.result === 'LOST' && 'text-muted-foreground line-through',
          )}
        >
          {odds}
        </div>
      </header>
      <ParlayLegList legs={legs} className='border-t border-border px-4' />
      {dropped > 0 && graded.result !== 'VOID' && (
        <p className='border-t border-border px-4 py-2 text-sm text-muted-foreground'>
          {dropped === 1 ? 'A leg' : `${dropped} legs`} dropped out, so the odds
          fell from {builtOdds}.
        </p>
      )}
    </article>
  );
}

/** A parlay's legs, each with its price and how it went. */
export function ParlayLegList({
  legs,
  className,
}: {
  legs: ParlayLegView[];
  className?: string;
}) {
  return (
    <ol className={cn('m-0 list-none divide-y divide-border p-0', className)}>
      {legs.map(leg => {
        const legResult =
          leg.result && leg.result !== 'PENDING'
            ? LEG_RESULT[leg.result]
            : null;
        return (
          <li key={leg.id} className='flex items-center gap-3 py-2'>
            <div className='min-w-0 flex-1'>
              <div className='font-semibold'>{legText(leg).title}</div>
              <div className='truncate text-sm text-muted-foreground'>
                {legText(leg).detail}
              </div>
            </div>
            <span className='tabular-nums text-muted-foreground'>
              {formatAmerican(leg.priceAmerican)}
            </span>
            <span
              className={cn(
                'min-w-16 shrink-0 text-right text-sm font-semibold',
                legResult?.className ?? 'text-muted-foreground',
              )}
            >
              {legResult ? (
                legResult.label
              ) : (
                <LocalDateTime value={leg.kickoff} options={KICKOFF_FORMAT} />
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
