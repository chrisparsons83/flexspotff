import type { ParlayLineView } from './types';
import { FOCUS_RING } from '~/components/ui/styles';
import { formatAmerican } from '~/libs/parlay/odds';
import { cn } from '~/utils';

/**
 * Chosen the way SegmentedControl marks its chosen segment: the tab surface
 * with the accent bar along its foot.
 */
const SELECTED =
  'border-tab-edge bg-tab bg-accent-gradient bg-[length:100%_var(--tab-bar)] bg-bottom bg-no-repeat font-semibold text-tab-foreground [background-origin:border-box]';

type Props = {
  line: ParlayLineView;
  selected: boolean;
  disabled: boolean;
  onToggle: (line: ParlayLineView) => void;
  /**
   * The price alone, for a table whose column says what the bet is. The
   * button still names the bet to a screen reader.
   */
  compact?: boolean;
};

/** One line on the board: press to add it to the parlay, again to take it off. */
export default function LineButton({
  line,
  selected,
  disabled,
  onToggle,
  compact = false,
}: Props) {
  const price = formatAmerican(line.priceAmerican);
  return (
    <button
      type='button'
      aria-pressed={selected}
      aria-label={
        compact ? `${line.groupLabel}, ${line.label}, ${price}` : undefined
      }
      disabled={disabled}
      onClick={() => onToggle(line)}
      className={cn(
        'flex flex-col items-center justify-center border px-2 text-sm leading-tight tabular-nums transition-colors duration-fast disabled:cursor-not-allowed disabled:opacity-50',
        compact ? 'min-h-10 w-full' : 'min-h-12 py-1',
        selected
          ? SELECTED
          : 'border-control-edge bg-control text-secondary-foreground enabled:hover:bg-accent',
        FOCUS_RING,
      )}
    >
      {!compact && <span className='font-semibold'>{line.label}</span>}
      <span className={cn(!compact && !selected && 'text-muted-foreground')}>
        {price}
      </span>
    </button>
  );
}
