import LineButton from './LineButton';
import type { ParlayLineView } from './types';
import { ChevronDownIcon } from '@radix-ui/react-icons';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible';
import { SegmentedControl } from '~/components/ui/segmented-control';
import { MARKETS, type MarketCategory } from '~/libs/parlay/markets';

const CATEGORIES: { value: Exclude<MarketCategory, 'game'>; label: string }[] =
  [
    { value: 'touchdowns', label: 'Touchdowns' },
    { value: 'passing', label: 'Passing' },
    { value: 'rushing', label: 'Rushing' },
    { value: 'receiving', label: 'Receiving' },
    { value: 'scrimmage', label: 'Rush + Rec' },
    { value: 'defense', label: 'Defense' },
    { value: 'kicking', label: 'Kicking' },
  ];

type Props = {
  /** The game's player props. */
  lines: ParlayLineView[];
  selectedIds: ReadonlySet<string>;
  onToggle: (line: ParlayLineView) => void;
  disabled: boolean;
};

/**
 * A game's player props, a tab per kind. Touchdowns read as a scorer table,
 * the rest as a row per player and stat, with the alternate lines folded
 * under the main one.
 */
export default function ParlayPropBoard({
  lines,
  selectedIds,
  onToggle,
  disabled,
}: Props) {
  const present = CATEGORIES.filter(category =>
    lines.some(line => line.category === category.value),
  );
  const [category, setCategory] = useState(present[0]?.value);
  const shown = lines.filter(line => line.category === category);
  const button = (line: ParlayLineView, compact = false) => (
    <LineButton
      key={line.id}
      line={line}
      selected={selectedIds.has(line.id)}
      disabled={disabled}
      onToggle={onToggle}
      compact={compact}
    />
  );

  return (
    <div className='grid grid-cols-1 gap-4'>
      {present.length > 1 && (
        <SegmentedControl
          label='Props'
          options={present}
          value={category!}
          onChange={setCategory}
        />
      )}
      {category === 'touchdowns' ? (
        <TouchdownTable lines={shown} button={button} />
      ) : (
        <PropRows lines={shown} selectedIds={selectedIds} button={button} />
      )}
    </div>
  );
}

type ButtonFor = (line: ParlayLineView, compact?: boolean) => JSX.Element;

const TD_COLUMNS: {
  label: string;
  matches: (line: ParlayLineView) => boolean;
}[] = [
  { label: 'Anytime', matches: l => l.market === 'player_anytime_td' },
  {
    label: '2+',
    matches: l => l.market === 'player_tds_over' && l.point === 1.5,
  },
  {
    label: '3+',
    matches: l => l.market === 'player_tds_over' && l.point === 2.5,
  },
  { label: 'First', matches: l => l.market === 'player_1st_td' },
];

/**
 * One row per scorer, shortest price first, as DraftKings lists them. A
 * column nobody in the game is offered in is left out.
 */
function TouchdownTable({
  lines,
  button,
}: {
  lines: ParlayLineView[];
  button: ButtonFor;
}) {
  // The database returns lines in no order of its own.
  const byPrice = [...lines].sort((a, b) => a.priceAmerican - b.priceAmerican);
  const players = [...new Set(byPrice.map(line => line.playerName!))];
  const columns = TD_COLUMNS.filter(column => lines.some(column.matches));

  return (
    // Scrolls inside its card on a narrow phone rather than widening the page.
    <div className='overflow-x-auto'>
      <table className='w-full border-collapse text-sm'>
        <thead>
          <tr className='text-muted-foreground'>
            <th className='py-1 text-left font-normal'>Player</th>
            {columns.map(column => (
              <th key={column.label} className='w-16 py-1 font-normal sm:w-20'>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {players.map(player => (
            <tr key={player} className='border-t border-border'>
              <th scope='row' className='py-1 pr-2 text-left font-semibold'>
                {player}
              </th>
              {columns.map(column => {
                const line = lines.find(
                  l => l.playerName === player && column.matches(l),
                );
                return (
                  <td key={column.label} className='p-0.5'>
                    {line && button(line, true)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A row per player and stat: the main over and under, and the alternate
 * ladder under them when DraftKings has one.
 */
function PropRows({
  lines,
  selectedIds,
  button,
}: {
  lines: ParlayLineView[];
  selectedIds: ReadonlySet<string>;
  button: ButtonFor;
}) {
  const groups = new Map<string, ParlayLineView[]>();
  for (const line of lines) {
    groups.set(line.group, [...(groups.get(line.group) ?? []), line]);
  }

  return (
    <ul className='m-0 grid list-none gap-8 p-0'>
      {[...groups.values()].map(group => {
        const main = group.filter(l => MARKETS[l.market].shape !== 'ladder');
        const ladder = group.filter(l => MARKETS[l.market].shape === 'ladder');
        // A picked alternate stays in view, as a picked prop does.
        const ladderPicked = ladder.some(l => selectedIds.has(l.id));
        return (
          <li
            key={group[0].group}
            role='group'
            aria-label={group[0].groupLabel}
          >
            <p className='mb-1 text-sm'>
              <span className='font-semibold'>{group[0].playerName}</span>{' '}
              <span className='text-muted-foreground'>
                {MARKETS[group[0].market].label}
              </span>
            </p>
            {main.length > 0 && (
              <div className='grid grid-cols-2 gap-2'>
                {main.map(line => button(line))}
              </div>
            )}
            {ladder.length > 0 &&
              (main.length === 0 ? (
                <Ladder lines={ladder} button={button} />
              ) : (
                <Collapsible defaultOpen={ladderPicked}>
                  <CollapsibleTrigger asChild>
                    <Button
                      type='button'
                      variant='secondary'
                      size='sm'
                      className='group mt-2 gap-2'
                    >
                      <span>
                        <span className='group-data-[state=open]:hidden'>
                          View
                        </span>
                        <span className='group-data-[state=closed]:hidden'>
                          Hide
                        </span>{' '}
                        {ladder.length} Alternate{' '}
                        {ladder.length === 1 ? 'Line' : 'Lines'}
                      </span>
                      <ChevronDownIcon
                        aria-hidden
                        className='size-4 shrink-0 transition-transform duration-fast group-data-[state=open]:rotate-180'
                      />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className='pt-2'>
                    <Ladder lines={ladder} button={button} />
                  </CollapsibleContent>
                </Collapsible>
              ))}
          </li>
        );
      })}
    </ul>
  );
}

function Ladder({
  lines,
  button,
}: {
  lines: ParlayLineView[];
  button: ButtonFor;
}) {
  return (
    <div className='grid grid-cols-3 gap-2 sm:grid-cols-5'>
      {lines.map(line => button(line))}
    </div>
  );
}
