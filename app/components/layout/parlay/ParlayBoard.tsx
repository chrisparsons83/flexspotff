import ParlayStandingsTable from './ParlayStandingsTable';
import { Link } from '@remix-run/react';
import type { ComponentProps } from 'react';
import { FOCUS_RING } from '~/components/ui/styles';
import { PHASE_LABEL, type ParlayPhase } from '~/libs/parlay/standings';
import { cn } from '~/utils';

/** What each board covers, under its name. */
const SPAN: Record<ParlayPhase, string> = {
  regular: 'Weeks 1 to 18',
  playoffs: 'Wild Card to Super Bowl',
};

/**
 * The address of one board. The season's address alone shows the board the
 * season is in; `?board=` asks for the other.
 */
export const boardHref = (base: string, year: number, phase: ParlayPhase) =>
  `${base}/${year}?board=${phase}`;

/**
 * The two boards side by side, as large links: the one shown carries the
 * accent, and each names the weeks it covers. A season with one board has
 * nothing to switch to, so it shows no switch.
 */
export function ParlayBoardSwitch({
  base,
  year,
  phase,
  boards,
}: {
  base: string;
  year: number;
  phase: ParlayPhase;
  boards: ParlayPhase[];
}) {
  if (boards.length < 2) return null;
  return (
    <nav aria-label='Leaderboard' className='grid max-w-2xl grid-cols-2 gap-2'>
      {boards.map(option => {
        const current = option === phase;
        return (
          <Link
            key={option}
            to={boardHref(base, year, option)}
            aria-current={current ? 'page' : undefined}
            preventScrollReset
            className={cn(
              'flex flex-col border-2 px-4 py-3 no-underline transition-colors duration-fast',
              current
                ? option === 'playoffs'
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-foreground bg-foreground text-background'
                : 'border-border bg-card text-muted-foreground hover:border-foreground hover:text-foreground',
              FOCUS_RING,
            )}
          >
            <span className='text-lg font-bold'>{PHASE_LABEL[option]}</span>
            <span className='text-sm opacity-80'>{SPAN[option]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * One board's hits under a band naming the board, so a screenshot or a quick
 * look cannot mistake one board for the other: the playoffs in the accent,
 * the regular season in plain ink.
 */
export function ParlayBoardTable({
  phase,
  rows,
}: {
  phase: ParlayPhase;
  rows: ComponentProps<typeof ParlayStandingsTable>['rows'];
}) {
  const playoffs = phase === 'playoffs';
  return (
    <div
      className={cn(
        'max-w-2xl border-t-4',
        playoffs ? 'border-primary' : 'border-foreground',
      )}
    >
      <p
        className={cn(
          'm-0 flex items-baseline justify-between gap-4 px-3 py-2 font-bold',
          playoffs ? 'bg-primary/10 text-primary' : 'bg-secondary',
        )}
      >
        <span>{PHASE_LABEL[phase]} Board</span>
        <span className='text-sm font-normal text-muted-foreground'>
          {SPAN[phase]}
        </span>
      </p>
      {rows.length === 0 ? (
        <p className='m-0 px-3 py-6 text-muted-foreground'>
          No {PHASE_LABEL[phase].toLowerCase()} parlays have hit yet.
        </p>
      ) : (
        <ParlayStandingsTable rows={rows} />
      )}
    </div>
  );
}
