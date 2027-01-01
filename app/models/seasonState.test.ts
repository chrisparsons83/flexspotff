import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import { truncateDB } from '~/utils/vitest';

const YEAR = 2026;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Monday night of each week, 00:15 UTC on the Tuesday, from 2026-09-15. */
const lastKickoff = (week: number) =>
  Date.UTC(YEAR, 8, 15 + (week - 1) * 7, 0, 15);
const WEEK_17 = lastKickoff(17);
/** Long enough after the last game for nothing but scoring to hold it open. */
const OFFSEASON = WEEK_17 + 30 * DAY;

const OVER = { inProgressYear: null, settledWeek: 0 };
const HELD_OPEN = { inProgressYear: YEAR, settledWeek: 17 };

let userId: string;
let playerId: string;
let teamId: string;
const gameIds = new Map<number, string>();

/**
 * `getSeasonState` as a request at `now` would see it. The module is loaded
 * afresh, so that no answer from an earlier call is still being reused.
 */
async function seasonStateAt(now: number) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  vi.resetModules();
  const { getSeasonState } = await import('./seasonState.server');
  return getSeasonState();
}

/** A member's DFS Survivor week, with a one-player lineup unless left empty. */
async function dfsWeek(
  week: number,
  { isScored, isEmpty = false }: { isScored: boolean; isEmpty?: boolean },
) {
  await prisma.dFSSurvivorUserYear.create({ data: { userId, year: YEAR } });
  await prisma.dFSSurvivorUserWeek.create({
    data: { userId, year: YEAR, week, isScored },
  });
  if (isEmpty) return;
  await prisma.dFSSurvivorUserEntry.create({
    data: {
      userId,
      year: YEAR,
      week,
      position: 'QB1',
      playerId,
      nflGameId: gameIds.get(week)!,
    },
  });
}

async function locksWeek(week: number, { isScored }: { isScored: boolean }) {
  const locks = await prisma.locksWeek.create({
    data: { year: YEAR, weekNumber: week, isWeekScored: isScored },
  });
  const game = await prisma.locksGame.create({
    data: { gameId: gameIds.get(week)!, locksWeekId: locks.id },
  });
  await prisma.locksGamePick.create({
    data: {
      userId,
      locksGameId: game.id,
      teamBetId: teamId,
      isActive: 1,
      isScored,
    },
  });
}

async function poolWeek(week: number, { isScored }: { isScored: boolean }) {
  const pool = await prisma.poolWeek.create({
    data: { year: YEAR, weekNumber: week, isWeekScored: isScored },
  });
  const game = await prisma.poolGame.create({
    data: {
      gameId: gameIds.get(week)!,
      homeSpread: -3.5,
      poolWeekId: pool.id,
    },
  });
  await prisma.poolGamePick.create({
    data: {
      userId,
      poolGameId: game.id,
      teamBetId: teamId,
      amountBet: 10,
      isScored,
    },
  });
}

async function qbWeek(week: number, { isScored }: { isScored: boolean }) {
  const qb = await prisma.qBStreamingWeek.create({
    data: { year: YEAR, week, isOpen: false, isScored },
  });
  const option = await prisma.qBStreamingWeekOption.create({
    data: {
      qbStreamingWeekId: qb.id,
      playerId,
      isDeep: false,
      nflGameId: gameIds.get(week)!,
    },
  });
  await prisma.qBSelection.create({
    data: {
      userId,
      qbStreamingWeekId: qb.id,
      standardPlayerId: option.id,
      deepPlayerId: option.id,
    },
  });
}

beforeEach(async () => {
  await truncateDB();
  gameIds.clear();

  await prisma.season.create({
    data: { year: YEAR, isCurrent: true, isOpenForRegistration: false },
  });
  const team = await prisma.nFLTeam.create({
    data: { sleeperId: 'KC', name: 'KC', location: 'KC', mascot: 'KC' },
  });
  teamId = team.id;
  // Week 18 is on the schedule, and has not been played when week 17 ends.
  for (let week = 1; week <= 18; week++) {
    const { id } = await prisma.nFLGame.create({
      data: {
        sleeperGameId: `game-${week}`,
        status: 'pre_game',
        year: YEAR,
        week,
        gameStartTime: new Date(lastKickoff(week)),
        homeTeamId: teamId,
        awayTeamId: teamId,
        homeTeamScore: 0,
        awayTeamScore: 0,
      },
    });
    gameIds.set(week, id);
  }
  const player = await prisma.player.create({
    data: {
      sleeperId: 'qb',
      firstName: '',
      lastName: 'QB',
      fullName: 'QB',
    },
  });
  playerId = player.id;
  const user = await prisma.user.create({
    data: {
      discordId: '1',
      handle: 'member',
      discordName: 'Member',
      discordAvatar: '',
    },
  });
  userId = user.id;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getSeasonState', () => {
  it('ends the season six hours after the last kickoff of week 17', async () => {
    expect(await seasonStateAt(WEEK_17 + 5 * HOUR)).toEqual({
      inProgressYear: YEAR,
      settledWeek: 16,
    });
    expect(await seasonStateAt(WEEK_17 + 7 * HOUR)).toEqual(OVER);
  });

  describe.each([
    ['Locks Challenge', locksWeek],
    ['Spread Pool', poolWeek],
    ['QB Streaming', qbWeek],
    ['DFS Survivor', dfsWeek],
  ])('with a week 17 entry in %s', (_, enter) => {
    it('stays in progress while the week is unscored', async () => {
      await enter(17, { isScored: false });

      expect(await seasonStateAt(OFFSEASON)).toEqual(HELD_OPEN);
    });

    it('ends once the week is scored', async () => {
      await enter(17, { isScored: true });

      expect(await seasonStateAt(OFFSEASON)).toEqual(OVER);
    });
  });

  it('is not held open by a DFS Survivor week with no entries', async () => {
    await dfsWeek(17, { isScored: false, isEmpty: true });

    expect(await seasonStateAt(OFFSEASON)).toEqual(OVER);
  });

  it('is not held open by an unscored week 16 pick', async () => {
    await locksWeek(16, { isScored: false });

    expect(await seasonStateAt(OFFSEASON)).toEqual(OVER);
  });
});
