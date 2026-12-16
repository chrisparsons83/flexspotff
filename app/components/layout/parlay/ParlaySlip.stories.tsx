import ParlaySlip from './ParlaySlip';
import { BEFORE_KICKOFF, THURSDAY_NIGHT, leg } from './fixtures';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof ParlaySlip> = {
  title: 'Games/Parlay Challenge/Slip',
  component: ParlaySlip,
  args: {
    activeSlot: 0,
    onSlotChange: () => {},
    onRemove: () => {},
    locked: false,
    saved: false,
    now: BEFORE_KICKOFF,
  },
  render: args => (
    <div className='max-w-sm'>
      <ParlaySlip {...args} />
    </div>
  ),
};
export default meta;

type Story = StoryObj<typeof ParlaySlip>;

const FOUR_LEGS = [
  leg(0, 'DAL -8.5', 'Spread'),
  leg(0, '100+', 'CeeDee Lamb Receiving Yards'),
  leg(2, 'Anytime TD', "D'Andre Swift Touchdowns"),
  leg(3, 'Over 54.5', 'Total'),
];

export const Empty: Story = { args: { slots: [[], [], []] } };

/** One leg is not a parlay yet, so it cannot be saved. */
export const OneLeg: Story = {
  name: 'One leg',
  args: { slots: [[leg(3, 'LAR -3', 'Spread')], [], []] },
};

export const Ready: Story = { args: { slots: [FOUR_LEGS, [], []] } };

/** A saved parlay that has not locked can be cleared. */
export const Saved: Story = {
  args: { slots: [FOUR_LEGS, [], []], saved: true },
};

/** The first game has kicked off, so the whole parlay has locked. */
export const Locked: Story = {
  args: {
    slots: [FOUR_LEGS, [], []],
    now: THURSDAY_NIGHT,
    locked: true,
    saved: true,
  },
};
