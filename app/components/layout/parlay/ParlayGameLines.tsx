import LineButton from './LineButton';
import ParlayPropBoard from './ParlayPropBoard';
import type { ParlayGameView, ParlayLineView } from './types';
import LocalDateTime from '~/components/ui/LocalDateTime';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible';
import type { MarketKey } from '~/libs/parlay/markets';

export const KICKOFF_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
};

/** The order a sportsbook lists game lines in. */
const GAME_LINE_ORDER: MarketKey[] = ['spreads', 'h2h', 'totals'];

type Props = {
  game: ParlayGameView;
  /** The lines on the parlay being built. */
  selectedIds: ReadonlySet<string>;
  onToggle: (line: ParlayLineView) => void;
  now: Date;
  /** Opens the props, for a page that shows one game. */
  defaultPropsOpen?: boolean;
};

/**
 * One game on the entry page: its spread, moneyline and total, and its player
 * props folded under them, since a game can carry hundreds. Everything on it
 * locks at kickoff.
 */
export default function ParlayGameLines({
  game,
  selectedIds,
  onToggle,
  now,
  defaultPropsOpen = false,
}: Props) {
  const kickedOff = game.kickoff <= now;
  const heading = `${game.awayTeam} at ${game.homeTeam}`;
  const props = game.lines.filter(line => line.category !== 'game');
  const propPicked = props.some(line => selectedIds.has(line.id));

  const rows = GAME_LINE_ORDER.map(market =>
    game.lines.filter(line => line.market === market),
  ).filter(lines => lines.length > 0);

  return (
    <section aria-label={heading} className='border border-border bg-card'>
      <div className='flex items-baseline justify-between gap-4 px-4 pb-2 pt-3'>
        <h3 className='font-semibold'>{heading}</h3>
        <span className='text-sm text-muted-foreground'>
          {kickedOff ? (
            'Kicked off'
          ) : (
            <LocalDateTime value={game.kickoff} options={KICKOFF_FORMAT} />
          )}
        </span>
      </div>
      <div className='grid gap-2 px-4 pb-4'>
        {rows.length === 0 && (
          <p className='text-sm text-muted-foreground'>
            DraftKings has no game lines for this game yet.
          </p>
        )}
        {rows.map(lines => (
          <div
            key={lines[0].market}
            role='group'
            aria-label={lines[0].groupLabel}
            className='grid grid-cols-[5.5rem_1fr_1fr] items-center gap-2'
          >
            <span className='text-sm text-muted-foreground'>
              {lines[0].groupLabel}
            </span>
            {lines.map(line => (
              <LineButton
                key={line.id}
                line={line}
                selected={selectedIds.has(line.id)}
                disabled={kickedOff}
                onToggle={onToggle}
              />
            ))}
          </div>
        ))}
        {props.length > 0 && (
          <Collapsible defaultOpen={defaultPropsOpen || propPicked}>
            <CollapsibleTrigger className='text-sm'>
              Player Props ({props.length})
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ParlayPropBoard
                lines={props}
                selectedIds={selectedIds}
                onToggle={onToggle}
                disabled={kickedOff}
              />
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </section>
  );
}
