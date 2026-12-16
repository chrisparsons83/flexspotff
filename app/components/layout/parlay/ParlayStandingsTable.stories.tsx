import ParlayStandingsTable from './ParlayStandingsTable';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Section } from '~/components/ui/section';
import { americanToDecimal } from '~/libs/parlay/odds';
import { hitLeaderboard, weekLabel } from '~/libs/parlay/standings';

const meta: Meta<typeof ParlayStandingsTable> = {
  title: 'Games/Parlay Challenge/Standings',
  component: ParlayStandingsTable,
};
export default meta;

type Story = StoryObj<typeof ParlayStandingsTable>;

const MEMBERS: Record<string, string> = {
  u1: 'Panda',
  u2: 'Lucky',
  u3: 'Gridiron Gus',
  u4: 'Kat',
};

const board = (hits: [string, string, number, number, number][]) =>
  hitLeaderboard(
    hits.map(([parlayId, userId, american, weekNumber, legs]) => ({
      parlayId,
      userId,
      weekNumber,
      legs,
      decimalOdds: americanToDecimal(american),
    })),
  ).map(row => ({
    ...row,
    member: MEMBERS[row.userId],
    week: weekLabel(row.weekNumber),
  }));

/** One member holds three places: the board ranks hits, not members. */
export const RegularSeason: Story = {
  render: () => (
    <Section title='2026 Regular Season Standings'>
      <ParlayStandingsTable
        rows={board([
          ['a', 'u2', 12500, 4, 6],
          ['b', 'u1', 2840, 9, 5],
          ['c', 'u2', 2840, 11, 4],
          ['d', 'u2', 1250, 2, 4],
          ['e', 'u3', 596, 7, 3],
          ['f', 'u4', 412, 13, 3],
        ])}
      />
    </Section>
  ),
};

export const Playoffs: Story = {
  render: () => (
    <Section title='2026 Playoff Standings'>
      <ParlayStandingsTable
        rows={board([
          ['g', 'u3', 1228, 19, 4],
          ['h', 'u1', 600, 20, 3],
        ])}
      />
    </Section>
  ),
};
