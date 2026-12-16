import ParlayGameLines from './ParlayGameLines';
import ParlaySlip from './ParlaySlip';
import { BEFORE_KICKOFF, WEEK6_GAMES, leg } from './fixtures';
import type { ParlayLegView, ParlayLineView } from './types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import GameHeader from '~/components/layout/games/GameHeader';
import { Section } from '~/components/ui/section';
import { PARLAYS_PER_WEEK, toggleLine } from '~/libs/parlay/slip';

/**
 * How the pieces sit together on /games/parlay-challenge/entries/:week.
 * Not a component of its own: the route will compose them like this.
 */
const meta: Meta = {
  title: 'Games/Parlay Challenge/Entry Page',
  parameters: {
    layout: 'fullscreen',
    remix: {
      path: '/games/parlay-challenge/entries/week-6',
      rootData: { user: { id: 'u1' } },
    },
  },
};
export default meta;

type Story = StoryObj;

const gameLabel = (line: ParlayLineView) => {
  const game = WEEK6_GAMES.find(g => g.id === line.gameId)!;
  return `${game.awayTeam} at ${game.homeTeam}`;
};

function EntryPage({ initial }: { initial: ParlayLegView[][] }) {
  const [slots, setSlots] = useState(initial);
  const [active, setActive] = useState(0);
  const legs = slots[active];

  const update = (next: ParlayLegView[]) =>
    setSlots(current => current.map((s, i) => (i === active ? next : s)));

  return (
    <div className='p-6'>
      <GameHeader
        title='Parlay Challenge'
        description='Build up to three parlays a week from the lines on offer. A parlay that hits scores its odds; a miss scores nothing, however long it was.'
        tabs={{ base: '/games/parlay-challenge' }}
      />
      <Section
        title='Week 6 Entry'
        description='Each parlay locks when its first game kicks off.'
      >
        <div className='grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]'>
          <div className='grid max-w-3xl gap-4'>
            {WEEK6_GAMES.map(game => (
              <ParlayGameLines
                key={game.id}
                game={game}
                selectedIds={new Set(legs.map(l => l.id))}
                onToggle={line =>
                  update(
                    toggleLine(legs, { ...line, gameLabel: gameLabel(line) }),
                  )
                }
                now={BEFORE_KICKOFF}
              />
            ))}
          </div>
          <div className='lg:sticky lg:top-6'>
            <ParlaySlip
              slots={slots}
              activeSlot={active}
              onSlotChange={setActive}
              onRemove={id => update(legs.filter(l => l.id !== id))}
              locked={false}
              saved={false}
              now={BEFORE_KICKOFF}
            />
          </div>
        </div>
      </Section>
    </div>
  );
}

const empty = () =>
  Array.from({ length: PARLAYS_PER_WEEK }, (): ParlayLegView[] => []);

export const Building: Story = {
  render: () => (
    <EntryPage
      initial={[
        [
          leg(0, 'DAL -8.5', 'Spread'),
          leg(0, '100+', 'CeeDee Lamb Receiving Yards'),
          leg(3, 'Over 54.5', 'Total'),
        ],
        [],
        [],
      ]}
    />
  ),
};

export const Empty: Story = { render: () => <EntryPage initial={empty()} /> };
