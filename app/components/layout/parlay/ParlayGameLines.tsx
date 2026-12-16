import LineButton from './LineButton';
import ParlayPropBoard from './ParlayPropBoard';
import type { ParlayGameView, ParlayLineView } from './types';
import LocalDateTime from '~/components/ui/LocalDateTime';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '~/components/ui/collapsible';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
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
  /** Starts on the props tab, for a page that shows one game. */
  defaultPropsOpen?: boolean;
  /**
   * Whether the game is shown in full or folded to its heading. Without it
   * the game starts open and folds on its own.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * One game on the entry page: its spread, moneyline and total on one tab and
 * its player props on another, since a game can carry hundreds. The heading
 * folds the whole game away. Everything on it locks at kickoff.
 */
export default function ParlayGameLines({
  game,
  selectedIds,
  onToggle,
  now,
  defaultPropsOpen = false,
  open,
  onOpenChange,
}: Props) {
  const kickedOff = game.kickoff <= now;
  const heading = `${game.awayTeam} at ${game.homeTeam}`;
  const props = game.lines.filter(line => line.category !== 'game');
  const propPicked = props.some(line => selectedIds.has(line.id));

  const rows = GAME_LINE_ORDER.map(market =>
    game.lines.filter(line => line.market === market),
  ).filter(lines => lines.length > 0);

  const gameLines = (
    <div className='grid gap-2'>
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
    </div>
  );

  return (
    <Collapsible asChild open={open} defaultOpen onOpenChange={onOpenChange}>
      <section aria-label={heading} className='border border-border bg-card'>
        <h3>
          <CollapsibleTrigger className='px-4 pb-2 pt-3'>
            <span className='flex flex-1 flex-wrap items-baseline justify-between gap-x-4'>
              <span>{heading}</span>
              <span className='text-sm font-normal text-muted-foreground'>
                {kickedOff ? (
                  'Kicked off'
                ) : (
                  <LocalDateTime
                    value={game.kickoff}
                    options={KICKOFF_FORMAT}
                  />
                )}
              </span>
            </span>
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent className='px-4 pb-4'>
          {props.length > 0 ? (
            <Tabs
              defaultValue={defaultPropsOpen || propPicked ? 'props' : 'lines'}
            >
              <TabsList>
                <TabsTrigger value='lines' className='text-sm'>
                  Game Lines
                </TabsTrigger>
                <TabsTrigger
                  value='props'
                  className='flex items-center gap-2 text-sm'
                >
                  Player Props
                </TabsTrigger>
              </TabsList>
              <TabsContent value='lines' className='mt-3'>
                {gameLines}
              </TabsContent>
              <TabsContent value='props' className='mt-3'>
                <ParlayPropBoard
                  lines={props}
                  selectedIds={selectedIds}
                  onToggle={onToggle}
                  disabled={kickedOff}
                />
              </TabsContent>
            </Tabs>
          ) : (
            gameLines
          )}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
