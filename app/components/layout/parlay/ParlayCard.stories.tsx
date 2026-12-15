import ParlayCard from './ParlayCard';
import { leg } from './fixtures';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof ParlayCard> = {
  title: 'Games/Parlay Challenge/Parlay Card',
  component: ParlayCard,
  render: args => (
    <div className='max-w-md'>
      <ParlayCard {...args} />
    </div>
  ),
};
export default meta;

type Story = StoryObj<typeof ParlayCard>;

/** Under way: some legs in, the rest still to play. */
export const Live: Story = {
  args: {
    title: 'Parlay 1',
    legs: [
      leg(0, 'DAL -8.5', 'Spread', 'WON'),
      leg(1, 'Anytime TD', 'Chase Brown Touchdowns', 'WON'),
      leg(2, 'Under 235.5', 'Jordan Love Passing Yards'),
      leg(3, 'Over 94.5', 'Puka Nacua Receiving Yards'),
    ],
  },
};

export const Hit: Story = {
  args: {
    title: 'Parlay 2',
    legs: [
      leg(0, '100+', 'CeeDee Lamb Receiving Yards', 'WON'),
      leg(0, 'Anytime TD', 'Javonte Williams Touchdowns', 'WON'),
      leg(2, 'CHI', 'Moneyline', 'WON'),
      leg(3, 'Anytime TD', 'Josh Allen Touchdowns', 'WON'),
    ],
  },
};

/** A miss scores nothing, however long it was. */
export const Missed: Story = {
  args: {
    title: 'Parlay 3',
    legs: [
      leg(0, 'Over 265.5', 'Dak Prescott Passing Yards', 'LOST'),
      leg(1, 'Under 42.5', 'Total', 'WON'),
      leg(3, 'LAR -3', 'Spread'),
    ],
  },
};

/** A push drops out and the rest are paid at the odds left. */
export const Pushed: Story = {
  args: {
    title: 'Parlay 1',
    legs: [
      leg(1, 'CIN -7', 'Spread', 'PUSH'),
      leg(2, 'Over 45.5', 'Total', 'WON'),
      leg(0, 'TB', 'Moneyline', 'WON'),
    ],
  },
};
