import type { WriteupGame } from '@prisma/client';

export type { WriteupGame } from '@prisma/client';

type GameDetails = {
  label: string;
  /** The game in the Writeups page's addresses. */
  slug: string;
  /** The stripe down the side of the game's embeds. */
  color: number;
  /** The site setting that holds its Discord channel. */
  channelSetting:
    | 'qbStreamingChannelId'
    | 'spreadPoolChannelId'
    | 'locksChannelId'
    | 'dfsSurvivorChannelId'
    | 'survivorChannelId';
};

/** The games that get a writeup each week, in the order they are listed. */
export const WRITEUP_GAMES: Record<WriteupGame, GameDetails> = {
  QB_STREAMING: {
    label: 'QB Streaming',
    slug: 'qb-streaming',
    color: 0x3498db,
    channelSetting: 'qbStreamingChannelId',
  },
  SPREAD_POOL: {
    label: 'Spread Pool',
    slug: 'spread-pool',
    color: 0x1f8b4c,
    channelSetting: 'spreadPoolChannelId',
  },
  LOCKS: {
    label: 'Locks Challenge',
    slug: 'locks-challenge',
    color: 0xc29f04,
    channelSetting: 'locksChannelId',
  },
  DFS_SURVIVOR: {
    label: 'DFS Survivor',
    slug: 'dfs-survivor',
    color: 0xab59b6,
    channelSetting: 'dfsSurvivorChannelId',
  },
  SURVIVOR: {
    label: 'Survivor',
    slug: 'survivor',
    color: 0xe67e22,
    channelSetting: 'survivorChannelId',
  },
};

/** Why a writeup can't be sent, as the page and a refused post both say it. */
export const NOT_SENT = {
  postingOff: 'Discord posting is off here, so nothing can be sent.',
  noChannel: (game: WriteupGame) =>
    `No channel is set for ${WRITEUP_GAMES[game].label}, so it can be drafted but not posted. Set one on the Settings page.`,
  noAlertsChannel: 'No admin alerts channel is set, so a test cannot be sent.',
};

export const WRITEUP_GAME_KEYS = Object.keys(WRITEUP_GAMES) as WriteupGame[];

export const writeupGameFromSlug = (slug: string | undefined) =>
  WRITEUP_GAME_KEYS.find(game => WRITEUP_GAMES[game].slug === slug);

export const writeupPath = (game: WriteupGame, week: number) =>
  `/admin/writeups/${WRITEUP_GAMES[game].slug}/${week}`;
