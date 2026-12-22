import type { NFLGame } from '@prisma/client';
import { prisma } from '~/db.server';
import { LAST_REGULAR_SEASON_WEEK } from '~/utils/nfl-weeks';

export type { NFLGame } from '@prisma/client';

export type GameCreate = Omit<NFLGame, 'id'>;

enum NFLGameStatus {
  Complete = 'complete',
  InGame = 'in_game',
  PreGame = 'pre_game',
}

export async function getNflGameById(id: NFLGame['id']) {
  return prisma.nFLGame.findUnique({
    where: {
      id,
    },
  });
}

export async function getWeekNflGames(
  year: NFLGame['year'],
  week: NFLGame['week'],
) {
  return prisma.nFLGame.findMany({
    where: {
      year,
      week,
    },
    include: {
      homeTeam: true,
      awayTeam: true,
    },
    orderBy: {
      gameStartTime: 'asc',
    },
  });
}

/**
 * The week the season is currently on: the earliest week that still has a game
 * left to kick off. Once every game of the year has started this returns the
 * last week of the season, so the entry page always lands somewhere real.
 *
 * There is no `Season.currentWeek` column and Sleeper's NFL state is only
 * fetched by sync jobs, so this derives it from the schedule we already store.
 * Postseason games (weeks 19 to 22) are left out: every game that asks for
 * the current week runs on the regular season.
 */
export async function getCurrentNflWeek(
  year: NFLGame['year'],
  now: Date,
): Promise<number | null> {
  const upcoming = await prisma.nFLGame.findFirst({
    where: {
      year,
      week: { lte: LAST_REGULAR_SEASON_WEEK },
      gameStartTime: { gt: now },
    },
    orderBy: [{ week: 'asc' }, { gameStartTime: 'asc' }],
    select: { week: true },
  });
  if (upcoming) return upcoming.week;

  const last = await prisma.nFLGame.findFirst({
    where: { year, week: { lte: LAST_REGULAR_SEASON_WEEK } },
    orderBy: { week: 'desc' },
    select: { week: true },
  });
  return last?.week ?? null;
}

/**
 * Regular season games in progress, which is what wakes the live score sync.
 * A postseason game drives none of its scoreboards.
 */
export async function getActiveNflGames() {
  return prisma.nFLGame.aggregate({
    where: {
      status: NFLGameStatus.InGame,
      week: { lte: LAST_REGULAR_SEASON_WEEK },
    },
    _count: {
      id: true,
    },
  });
}

/**
 * Stored games this season that have not started yet, with their kickoff
 * times. The score monitor watches these to tell when a kickoff is due,
 * including a game Sleeper has not marked as in progress even though its
 * kickoff has passed.
 */
export async function getPreGameNflGames(year: NFLGame['year']) {
  return prisma.nFLGame.findMany({
    where: {
      year,
      status: NFLGameStatus.PreGame,
    },
    select: { gameStartTime: true },
  });
}

/** The weeks of a season with a game in progress right now. */
export async function getLiveNflWeeks(year: NFLGame['year']) {
  const games = await prisma.nFLGame.findMany({
    where: { year, status: NFLGameStatus.InGame },
    select: { week: true },
    distinct: ['week'],
  });
  return new Set(games.map(game => game.week));
}

/**
 * The weeks of a season whose stored games have all kicked off. A week with
 * no games stored yet, like a playoff round before its bracket is set, is not
 * among them.
 */
export async function getKickedOffNflWeeks(year: NFLGame['year'], now: Date) {
  const weeks = await prisma.nFLGame.groupBy({
    by: ['week'],
    where: { year },
    _max: { gameStartTime: true },
  });
  return new Set(
    weeks
      .filter(week => week._max.gameStartTime && week._max.gameStartTime <= now)
      .map(week => week.week),
  );
}

/** How many of each week's games are still to kick off, by week. */
export async function getUpcomingNflGameCounts(
  year: NFLGame['year'],
  now: Date,
) {
  const weeks = await prisma.nFLGame.groupBy({
    by: ['week'],
    where: { year, gameStartTime: { gt: now } },
    _count: { id: true },
  });
  return new Map(weeks.map(week => [week.week, week._count.id]));
}

export async function upsertNflGame(game: GameCreate) {
  return prisma.nFLGame.upsert({
    where: {
      sleeperGameId: game.sleeperGameId,
    },
    update: {
      ...game,
    },
    create: {
      ...game,
    },
  });
}

/**
 * Deletes the given NFL games, skipping any that a game mode still points at
 * (only a week that is already scored should). Deleting a game would cascade
 * away QB Streaming options, so it is never left to the cascade.
 */
export async function deleteUnreferencedNflGames(ids: NFLGame['id'][]) {
  if (ids.length === 0) return { count: 0 };

  return prisma.nFLGame.deleteMany({
    where: {
      id: { in: ids },
      poolGame: null,
      locksGame: null,
      QBStreamingWeekOption: { none: {} },
      dfsSurvivorEntries: { none: {} },
      // Deleting a game cascades to its parlay lines and every leg on them.
      parlayLines: { none: {} },
    },
  });
}
