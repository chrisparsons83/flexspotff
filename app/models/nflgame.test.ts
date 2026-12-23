import {
  getActiveNflGames,
  getCurrentNflWeek,
  getPreGameNflGames,
  upsertNflGame,
} from './nflgame.server';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { truncateDB } from '~/utils/vitest';

const team = (sleeperId: string) =>
  prisma.nFLTeam.create({
    data: {
      sleeperId,
      name: sleeperId,
      location: sleeperId,
      mascot: sleeperId,
    },
  });

describe('postseason games', () => {
  let homeTeamId: string;
  let awayTeamId: string;

  const game = (week: number, kickoff: string, status = 'pre_game') =>
    upsertNflGame({
      sleeperGameId: `game-${week}`,
      status,
      gameStartTime: new Date(kickoff),
      year: 2026,
      week,
      homeTeamId,
      homeTeamScore: 0,
      awayTeamId,
      awayTeamScore: 0,
    });

  beforeEach(async () => {
    await truncateDB();
    homeTeamId = (await team('CAR')).id;
    awayTeamId = (await team('LAR')).id;
  });

  it('do not move the other games past week 18', async () => {
    await game(18, '2027-01-03T18:00:00Z', 'complete');
    await game(19, '2027-01-09T21:30:00Z');

    expect(
      await getCurrentNflWeek(2026, new Date('2027-01-05T12:00:00Z')),
    ).toBe(18);
  });

  it('do not wake the live score sync', async () => {
    await game(19, '2027-01-09T21:30:00Z', 'in_game');

    expect((await getActiveNflGames())._count.id).toBe(0);
  });
});

describe('getPreGameNflGames', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('lists the kickoffs of only the games not yet started this season', async () => {
    const home = await team('CAR');
    const away = await team('LAR');
    const game = (week: number, kickoff: string, status: string, year = 2026) =>
      upsertNflGame({
        sleeperGameId: `game-${year}-${week}`,
        status,
        gameStartTime: new Date(kickoff),
        year,
        week,
        homeTeamId: home.id,
        homeTeamScore: 0,
        awayTeamId: away.id,
        awayTeamScore: 0,
      });
    await game(3, '2026-09-20T17:00:00Z', 'pre_game');
    await game(4, '2026-09-27T17:00:00Z', 'in_game');
    await game(5, '2026-10-04T17:00:00Z', 'complete');
    await game(3, '2025-09-21T17:00:00Z', 'pre_game', 2025);

    expect(await getPreGameNflGames(2026)).toEqual([
      { gameStartTime: new Date('2026-09-20T17:00:00Z') },
    ]);
  });
});
