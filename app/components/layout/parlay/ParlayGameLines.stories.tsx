import ParlayGameLines from './ParlayGameLines';
import { BEFORE_KICKOFF, THURSDAY_NIGHT, WEEK6_GAMES } from './fixtures';
import type { ParlayLineView } from './types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { toggleLine } from '~/libs/parlay/slip';

const meta: Meta<typeof ParlayGameLines> = {
  title: 'Games/Parlay Challenge/Game Lines',
  component: ParlayGameLines,
};
export default meta;

type Story = StoryObj<typeof ParlayGameLines>;

function Interactive({
  game,
  propsOpen = false,
}: {
  game: number;
  propsOpen?: boolean;
}) {
  const [legs, setLegs] = useState<ParlayLineView[]>([]);
  return (
    <div className='max-w-2xl'>
      <ParlayGameLines
        game={WEEK6_GAMES[game]}
        selectedIds={new Set(legs.map(leg => leg.id))}
        onToggle={line => setLegs(current => toggleLine(current, line))}
        now={BEFORE_KICKOFF}
        defaultPropsOpen={propsOpen}
      />
    </div>
  );
}

/**
 * Every line DraftKings had on Buccaneers at Cowboys. Press a line to add it;
 * press the other side, or another line on the same player and stat, to swap.
 */
export const FullBoard: Story = {
  name: 'Full board',
  render: () => <Interactive game={0} propsOpen />,
};

/** Props folded away, as each game first appears on the entry page. */
export const Folded: Story = { render: () => <Interactive game={3} /> };

/** A game DraftKings had little on yet: game lines and two scorers. */
export const ThinGame: Story = {
  name: 'Thin game',
  render: () => <Interactive game={1} propsOpen />,
};

/** Once the game starts, nothing on it can be picked. */
export const KickedOff: Story = {
  name: 'Kicked off',
  args: {
    game: WEEK6_GAMES[0],
    selectedIds: new Set(),
    onToggle: () => {},
    now: THURSDAY_NIGHT,
  },
  render: args => (
    <div className='max-w-2xl'>
      <ParlayGameLines {...args} />
    </div>
  ),
};
