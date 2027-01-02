/**
 * The end of a DFS Survivor season: one member, a week 17 with a Sunday and a
 * Monday night game, and the week 18 the NFL schedule has after it.
 */
import { prisma } from '~/db.server';
import { createDfsSurvivorYear } from '~/models/dfssurvivoryear.server';
import { truncateDB } from '~/utils/vitest';

export const YEAR = 2026;

/** Monday afternoon of week 17: its last game has yet to kick off. */
export const BEFORE_LAST_KICKOFF = new Date('2027-01-04T18:00:00Z');
/** Monday night of week 17, its last game under way, so the week is now 18. */
export const AFTER_LAST_KICKOFF = new Date('2027-01-05T02:00:00Z');

const GAMES = [
  {
    key: 'sunday',
    week: 17,
    home: 'KC',
    away: 'BUF',
    at: '2027-01-03T18:00:00Z',
  },
  {
    key: 'monday',
    week: 17,
    home: 'DET',
    away: 'SF',
    at: '2027-01-05T01:15:00Z',
  },
  {
    key: 'week18',
    week: 18,
    home: 'KC',
    away: 'SF',
    at: '2027-01-10T18:00:00Z',
  },
] as const;

/** Empties the database and fills it. Kickoffs are read against the clock. */
export async function seedDfsSeasonEnd() {
  await truncateDB();

  const teams = new Map<string, string>();
  for (const abbr of ['KC', 'BUF', 'DET', 'SF']) {
    const team = await prisma.nFLTeam.create({
      data: { sleeperId: abbr, name: abbr, location: abbr, mascot: abbr },
    });
    teams.set(abbr, team.id);
  }
  const games = {} as Record<(typeof GAMES)[number]['key'], string>;
  for (const game of GAMES) {
    const { id } = await prisma.nFLGame.create({
      data: {
        sleeperGameId: game.key,
        status: 'pre_game',
        year: YEAR,
        week: game.week,
        gameStartTime: new Date(game.at),
        homeTeamId: teams.get(game.home)!,
        awayTeamId: teams.get(game.away)!,
        homeTeamScore: 0,
        awayTeamScore: 0,
      },
    });
    games[game.key] = id;
  }

  const season = await prisma.season.create({
    data: {
      year: YEAR,
      isCurrent: true,
      isOpenForRegistration: false,
      isOpenForDFSSurvivor: true,
    },
  });
  const user = await prisma.user.create({
    data: {
      discordId: '1',
      handle: 'member',
      discordName: 'Member',
      discordAvatar: '',
    },
  });
  await createDfsSurvivorYear(user.id, YEAR);
  const player = await prisma.player.create({
    data: {
      sleeperId: 'mahomes',
      firstName: '',
      lastName: 'Mahomes',
      fullName: 'Mahomes',
      position: 'QB',
    },
  });

  return {
    season,
    userId: user.id,
    /** Puts a player in the member's week 17 lineup, for one of its games. */
    enterWeek17: (game: 'sunday' | 'monday') =>
      prisma.dFSSurvivorUserEntry.create({
        data: {
          userId: user.id,
          year: YEAR,
          week: 17,
          position: 'QB1',
          playerId: player.id,
          nflGameId: games[game],
        },
      }),
    /** Finishes the Sunday game, the lineup's player having scored in it. */
    async playSunday(points: number) {
      await prisma.nFLGame.update({
        where: { id: games.sunday },
        data: { status: 'complete' },
      });
      await prisma.playerWeekScore.create({
        data: { playerId: player.id, year: YEAR, week: 17, points },
      });
    },
    scoreWeek17: () =>
      prisma.dFSSurvivorUserWeek.updateMany({
        where: { year: YEAR, week: 17 },
        data: { isScored: true },
      }),
  };
}
