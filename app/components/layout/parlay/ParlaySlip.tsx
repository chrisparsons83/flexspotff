import { KICKOFF_FORMAT } from './ParlayGameLines';
import type { ParlayLegView } from './types';
import { legText } from './views';
import { Cross2Icon } from '@radix-ui/react-icons';
import LocalDateTime from '~/components/ui/LocalDateTime';
import { Button } from '~/components/ui/button';
import { SegmentedControl } from '~/components/ui/segmented-control';
import { hasSameGameLegs } from '~/libs/parlay/correlation';
import { formatAmerican, formatParlayOdds } from '~/libs/parlay/odds';
import { locksAt, slipProblem } from '~/libs/parlay/slip';

type Props = {
  /** The week's parlays, one slot each, with the legs on each. */
  slots: ParlayLegView[][];
  activeSlot: number;
  onSlotChange: (slot: number) => void;
  onRemove: (lineId: string) => void;
  /**
   * Whether the saved parlay in this slot has locked. Read from what was
   * saved, not the draft: a draft with a leg that just kicked off can still
   * have it taken off and be saved.
   */
  locked: boolean;
  /** A parlay is saved in this slot, so it can be cleared. */
  saved: boolean;
  now: Date;
};

/**
 * The bet slip: the week's three parlays as tabs, the legs on the one being
 * built, and what it would pay. It sits beside the games on a wide screen and
 * under them on a phone.
 */
export default function ParlaySlip({
  slots,
  activeSlot,
  onSlotChange,
  onRemove,
  locked,
  saved,
  now,
}: Props) {
  const legs = slots[activeSlot] ?? [];
  const name = `Parlay ${activeSlot + 1}`;
  const odds = formatParlayOdds(legs);
  const sameGame = hasSameGameLegs(legs);
  const lock = locksAt(legs);
  const problem = locked ? null : slipProblem(legs, now);

  return (
    <aside aria-label='Parlay slip' className='border border-border bg-card'>
      {/* Super Bowl week allows one parlay, which needs no tabs. */}
      {slots.length > 1 && (
        <div className='border-b border-border p-4'>
          <SegmentedControl
            label='Parlay'
            size='md'
            className='grid grid-cols-3'
            value={activeSlot}
            onChange={onSlotChange}
            options={slots.map((_, slot) => ({
              value: slot,
              label: `Parlay ${slot + 1}`,
            }))}
          />
        </div>
      )}

      {legs.length === 0 ? (
        <p className='px-4 py-6 text-muted-foreground'>
          Pick lines from the games to start this parlay.
        </p>
      ) : (
        <ol className='m-0 list-none divide-y divide-border p-0 px-4'>
          {legs.map(leg => (
            <li key={leg.id} className='flex items-center gap-3 py-3'>
              <div className='min-w-0 flex-1'>
                <div className='font-semibold'>{legText(leg).title}</div>
                <div className='truncate text-sm text-muted-foreground'>
                  {legText(leg).detail}
                </div>
              </div>
              <span className='tabular-nums'>
                {formatAmerican(leg.priceAmerican)}
              </span>
              {!locked && (
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  aria-label={`Remove ${leg.label}`}
                  onClick={() => onRemove(leg.id)}
                >
                  <Cross2Icon aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      <div className='grid gap-4 border-t border-border p-4'>
        <div className='flex items-end justify-between gap-4'>
          <div>
            <div className='text-sm text-muted-foreground'>
              {sameGame ? 'Same-Game Odds' : 'Odds'}
            </div>
            <div className='text-3xl font-extrabold tabular-nums'>
              {odds ?? 'None'}
            </div>
          </div>
          <div className='text-right text-sm text-muted-foreground'>
            <div>
              {legs.length} {legs.length === 1 ? 'leg' : 'legs'}
            </div>
            {lock && (
              <div>
                {locked ? 'Locked' : 'Locks'}{' '}
                <LocalDateTime value={lock} options={KICKOFF_FORMAT} />
              </div>
            )}
          </div>
        </div>
        {problem && legs.length > 0 && (
          <p className='text-sm text-muted-foreground'>{problem}</p>
        )}
        {/* A locked parlay says so beside its odds; a dead button would only
            repeat it. */}
        {!locked && (
          <Button type='submit' disabled={!!problem}>
            Save {name}
          </Button>
        )}
        {!locked && saved && (
          <Button
            type='submit'
            name='_action'
            value='clear'
            variant='secondary'
          >
            Clear {name}
          </Button>
        )}
      </div>
    </aside>
  );
}
