import WriteupStats from './WriteupStats';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SurvivorFigures, WeeklyFigures } from '~/libs/writeups/figures';
import type { WeekPicks } from '~/libs/writeups/figures.server';

const LONG = {
  discordId: '100000000000000001',
  name: 'Planks #DARNOLDMOGSURPOVERTYTEAM',
  username: 'planks',
};
const SHORT = {
  discordId: '100000000000000002',
  name: 'Panda',
  username: 'pandabair',
};

const rootData = {
  canViewProfiles: true,
  profileHandles: { 'user-long': 'planks', 'user-short': 'pandabair' },
};

const standings = [
  { ...LONG, userId: 'user-long', rank: 1, score: 212.4, label: '212.40' },
  { ...SHORT, userId: 'user-short', rank: 2, score: 198.1, label: '198.10' },
];

const overall = standings.map(row => ({
  ...row,
  previousRank: row.rank === 1 ? 2 : 1,
}));

const weekly = (
  game: WeeklyFigures['game'],
  breakdown: WeeklyFigures['breakdown'],
): WeeklyFigures => ({
  game,
  year: 2026,
  week: 14,
  notReady: null,
  results: standings,
  overall,
  breakdown,
});

const dfsEntry = (position: string, playerName: string, points: number) => ({
  id: `entry-${position}`,
  userId: 'user-long',
  year: 2026,
  week: 14,
  nflGameId: 'game-1',
  playerId: `player-${position}`,
  position,
  points,
  createdAt: new Date('2026-12-06T00:00:00Z'),
  updatedAt: new Date('2026-12-06T00:00:00Z'),
  isLocked: true,
  isScored: true,
  player: { fullName: playerName, position: position.replace(/\d+$/, '') },
});

const dfsPicks: WeekPicks = {
  game: 'DFS_SURVIVOR',
  picks: [
    dfsEntry('QB1', 'Patrick Mahomes', 24.5),
    dfsEntry('RB1', 'Christian McCaffrey', 19.2),
    dfsEntry('RB2', 'Bijan Robinson', 15.8),
    dfsEntry('WR1', 'Ja’Marr Chase', 22.1),
    dfsEntry('WR2', 'Amon-Ra St. Brown', 14.9),
    dfsEntry('WR3', 'Puka Nacua', 11.3),
    dfsEntry('TE1', 'Travis Kelce', 9.7),
    dfsEntry('FLEX', 'Breece Hall', 13.4),
    dfsEntry('DST1', 'Buffalo Bills', 8.0),
  ],
};

const qbPicks: WeekPicks = {
  game: 'QB_STREAMING',
  picks: [
    {
      userId: 'user-long',
      standardPlayer: {
        nflGame: { gameStartTime: new Date('2026-12-06T18:00:00Z') },
        player: { fullName: 'Patrick Mahomes' },
        pointsScored: 24.5,
      },
      deepPlayer: {
        nflGame: { gameStartTime: new Date('2026-12-06T18:00:00Z') },
        player: { fullName: 'Justin Herbert' },
        pointsScored: 18.2,
      },
    },
  ],
};

const spreadBet = (id: string, mascot: string, resultWonLoss: number) => ({
  id,
  userId: 'user-long',
  amountBet: 100,
  teamBetId: id,
  teamBet: { mascot },
  poolGame: { homeSpread: -3.5, game: { homeTeamId: id } },
  resultWonLoss,
  isScored: true,
});

const spreadPicks = {
  game: 'SPREAD_POOL',
  picks: [
    spreadBet('bet-1', 'Buccaneers', 90.91),
    spreadBet('bet-2', 'Commanders', -100),
  ],
} as unknown as WeekPicks;

const meta: Meta<typeof WriteupStats> = {
  title: 'Writeups/WriteupStats',
  component: WriteupStats,
  parameters: { remix: { rootData } },
  decorators: [
    // The writeup page's stats column at its narrowest beside the editor, on a
    // 1024px screen. A story at full width would never cut a name.
    Story => (
      <div className='max-w-[353px]'>
        <Story />
      </div>
    ),
  ],
};
export default meta;

type Story = StoryObj<typeof WriteupStats>;

/**
 * A long Discord name in the standings must not push the Week and Overall
 * tables sideways, with the picks open or closed.
 */
export const DfsSurvivorWeek: Story = {
  name: 'DFS Survivor week, with a long name',
  args: {
    figures: weekly('DFS_SURVIVOR', { kind: 'lineups', lineups: [] }),
    picks: dfsPicks,
  },
};

export const QbStreamingWeek: Story = {
  name: 'QB Streaming week, with a long name',
  args: {
    figures: weekly('QB_STREAMING', { kind: 'quarterbacks', lists: [] }),
    picks: qbPicks,
  },
};

export const SpreadPoolWeek: Story = {
  name: 'Spread Pool week, with a long name',
  args: {
    figures: weekly('SPREAD_POOL', { kind: 'bets', rows: [] }),
    picks: spreadPicks,
  },
};

export const LocksWeek: Story = {
  name: 'Locks Challenge week, with a long name',
  args: {
    figures: weekly('LOCKS', { kind: 'teams', rows: [] }),
    picks: { game: 'LOCKS', picks: [] },
  },
};

const survivor: SurvivorFigures = {
  game: 'SURVIVOR',
  year: 2026,
  week: 14,
  notReady: null,
  pools: [
    {
      id: 'pool-1',
      name: 'Survivor Pool',
      summary: null,
      out: [{ member: LONG, team: 'KC' }],
      left: [SHORT],
      winners: null,
    },
  ],
};

/** Survivor's lists cut the name, and keep the team in full beside it. */
export const SurvivorPools: Story = {
  name: 'Survivor pools, with a long name',
  args: { figures: survivor, picks: null },
};
