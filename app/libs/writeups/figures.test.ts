import { getWriteupFigures } from './figures.server';
import { getWriteupOverview, getWriteupProgress } from './weeks.server';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { deserializeRemix } from 'remix-typedjson';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import { loader as dfsWeekPage } from '~/routes/games.dfs-survivor.standings.$year.$week';
import { loader as dfsSeasonPage } from '~/routes/games.dfs-survivor.standings.$year._index';
import { loader as locksWeekPage } from '~/routes/games.locks-challenge.standings.$year.$week';
import { loader as locksSeasonPage } from '~/routes/games.locks-challenge.standings.$year._index';
import { loader as qbWeekPage } from '~/routes/games.qb-streaming.standings.$year.$week';
import { loader as qbSeasonPage } from '~/routes/games.qb-streaming.standings.$year._index';
import { loader as poolWeekPage } from '~/routes/games.spread-pool.standings.$year.$week';
import { loader as poolSeasonPage } from '~/routes/games.spread-pool.standings.$year._index';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/services/auth.server', () => ({
  authenticator: { isAuthenticated: vi.fn().mockResolvedValue({ id: 'me' }) },
}));

const YEAR = 2026;
const NAMES = ['ann', 'bob', 'cat', 'dee'] as const;
type Name = (typeof NAMES)[number];

/** A week's Monday night, long over unless the test moves it. */
const kickoff = (week: number) => new Date(Date.UTC(2025, 8, 7 + week * 7, 17));

const gameIds = new Map<number, string>();
const teamIds: Record<'home' | 'away', string> = { home: '', away: '' };

async function seed() {
  gameIds.clear();
  await prisma.season.create({
    data: {
      year: YEAR,
      isCurrent: true,
      isOpenForRegistration: false,
      isOpenForFSquared: false,
      registrationSize: 60,
    },
  });
  for (const [index, name] of NAMES.entries()) {
    await prisma.user.create({
      data: {
        id: name,
        discordId: `10000000000000000${index}`,
        discordName: name,
        discordAvatar: '',
        discordRoles: [],
        handle: name,
      },
    });
  }
  for (const side of ['home', 'away'] as const) {
    teamIds[side] = (
      await prisma.nFLTeam.create({
        data: { sleeperId: side, name: side, location: side, mascot: side },
      })
    ).id;
  }
  for (const week of [1, 2, 3]) {
    const game = await prisma.nFLGame.create({
      data: {
        sleeperGameId: `game-${week}`,
        status: 'complete',
        gameStartTime: kickoff(week),
        year: YEAR,
        week,
        homeTeamId: teamIds.home,
        homeTeamScore: 20,
        awayTeamId: teamIds.away,
        awayTeamScore: 10,
      },
    });
    gameIds.set(week, game.id);
  }
}

const player = (name: string) =>
  prisma.player.upsert({
    where: { sleeperId: name },
    update: {},
    create: {
      sleeperId: name,
      firstName: name,
      lastName: name,
      fullName: name,
      position: 'QB',
    },
  });

/** Each member's standard and deep points for a QB Streaming week. */
async function qbWeek(
  week: number,
  scores: Partial<Record<Name, [number, number]>>,
  isScored = true,
) {
  const qb = await prisma.qBStreamingWeek.create({
    data: { year: YEAR, week, isOpen: true, isScored },
  });
  const option = async (isDeep: boolean, points: number) => {
    const { id: playerId } = await player(
      `${isDeep ? 'deep' : 'std'}${points}`,
    );
    return prisma.qBStreamingWeekOption.upsert({
      where: {
        weekIdAndPlayerId: { qbStreamingWeekId: qb.id, playerId },
      },
      update: {},
      create: {
        qbStreamingWeekId: qb.id,
        playerId,
        isDeep,
        pointsScored: points,
        nflGameId: gameIds.get(week)!,
      },
    });
  };
  for (const [userId, [standard, deep]] of Object.entries(scores)) {
    await prisma.qBSelection.create({
      data: {
        userId,
        qbStreamingWeekId: qb.id,
        standardPlayerId: (await option(false, standard)).id,
        deepPlayerId: (await option(true, deep)).id,
      },
    });
  }
}

/** Each member's bet on the home team, or 'missed'. Positive won. */
async function poolWeek(
  week: number,
  nets: Partial<Record<Name, number | 'missed'>>,
) {
  const pool = await prisma.poolWeek.create({
    data: { year: YEAR, weekNumber: week, isWeekScored: true },
  });
  const game = await prisma.poolGame.create({
    data: {
      gameId: gameIds.get(week)!,
      homeSpread: -3.5,
      poolWeekId: pool.id,
    },
  });
  for (const [userId, net] of Object.entries(nets)) {
    if (net === 'missed') {
      await prisma.poolWeekMissed.create({
        data: { userId, poolWeekId: pool.id },
      });
      continue;
    }
    await prisma.poolGamePick.create({
      data: {
        userId,
        poolGameId: game.id,
        teamBetId: net > 0 ? teamIds.home : teamIds.away,
        amountBet: Math.abs(net),
        resultWonLoss: net,
        isScored: true,
        isWin: net > 0 ? 1 : 0,
        isLoss: net < 0 ? 1 : 0,
      },
    });
  }
}

async function locksWeek(
  week: number,
  results: Partial<Record<Name, 'win' | 'loss'>>,
) {
  const locks = await prisma.locksWeek.create({
    data: { year: YEAR, weekNumber: week, isWeekScored: true },
  });
  const game = await prisma.locksGame.create({
    data: { gameId: gameIds.get(week)!, locksWeekId: locks.id },
  });
  for (const [userId, result] of Object.entries(results)) {
    await prisma.locksGamePick.create({
      data: {
        userId,
        locksGameId: game.id,
        teamBetId: result === 'win' ? teamIds.home : teamIds.away,
        isActive: 1,
        isScored: true,
        isWin: result === 'win' ? 1 : 0,
        isLoss: result === 'loss' ? 1 : 0,
      },
    });
  }
}

/** Each member's one-player lineup. Null joined but set no lineup. */
async function dfsWeek(
  week: number,
  points: Partial<Record<Name, number | null>>,
  isScored = true,
) {
  for (const [userId, score] of Object.entries(points)) {
    await prisma.dFSSurvivorUserYear.upsert({
      where: { userId_year: { userId, year: YEAR } },
      update: {},
      create: { userId, year: YEAR },
    });
    await prisma.dFSSurvivorUserWeek.create({
      data: { userId, year: YEAR, week, isScored },
    });
    if (score === null) continue;
    await prisma.dFSSurvivorUserEntry.create({
      data: {
        userId,
        year: YEAR,
        week,
        position: 'QB1',
        points: score,
        nflGameId: gameIds.get(week)!,
        playerId: (await player(`dfs-${userId}`)).id,
      },
    });
  }
}

type Loader = (args: LoaderFunctionArgs) => Promise<Response>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function page(loader: unknown, week?: number): Promise<any> {
  const response = await (loader as Loader)({
    request: new Request('http://localhost/'),
    params: {
      year: `${YEAR}`,
      week: week === undefined ? undefined : `${week}`,
    },
    context: {},
  });
  return deserializeRemix(await response.json());
}

async function weekly(
  game: 'QB_STREAMING' | 'SPREAD_POOL' | 'LOCKS' | 'DFS_SURVIVOR',
  week: number,
) {
  const loaded = await getWriteupFigures({ game, year: YEAR, week });
  if (!loaded || loaded.figures.game === 'SURVIVOR') {
    throw new Error(`No figures for ${game}`);
  }
  return loaded.figures;
}

/** [member, rank, score] for every row, in a fixed order. */
const summary = (rows: { userId: string; rank: number; score: number }[]) =>
  rows
    .map(({ userId, rank, score }) => [userId, rank, score] as const)
    .sort(([a], [b]) => a.localeCompare(b));

describe('writeup figures', () => {
  beforeEach(async () => {
    await truncateDB();
    await seed();
  });

  it('matches the QB Streaming standings pages', async () => {
    await qbWeek(1, { ann: [20, 5], bob: [15, 10], cat: [3, 2] });
    await qbWeek(2, { ann: [1, 1], bob: [10, 10], dee: [30, 3] });
    const figures = await weekly('QB_STREAMING', 2);

    const week = await page(qbWeekPage, 2);
    const season = await page(qbSeasonPage);
    type PageRow = { userId: string; rank: number; pointsScored: number };
    const fromPage = (rows: PageRow[]) =>
      summary(rows.map(row => ({ ...row, score: row.pointsScored })));

    expect(summary(figures.results)).toEqual(fromPage(week.rankings));
    expect(summary(figures.overall)).toEqual(
      fromPage(season.qbStreamingResults),
    );
    expect(summary(figures.overall)).toEqual([
      ['ann', 3, 27],
      ['bob', 1, 45],
      ['cat', 4, 5],
      ['dee', 2, 33],
    ]);
  });

  it('matches the Spread Pool standings pages, and shows the bank', async () => {
    await poolWeek(1, { ann: 50, bob: -30, cat: 'missed' });
    await poolWeek(2, { ann: -10, bob: 'missed', cat: 'missed', dee: 40 });
    const figures = await weekly('SPREAD_POOL', 2);

    const week = await page(poolWeekPage, 2);
    const season = await page(poolSeasonPage);
    type PageData = {
      amountWonLoss: { userId: string; _sum: { resultWonLoss: number } }[];
      userIdToRankMap: Map<string, number>;
    };
    const fromPage = ({ amountWonLoss, userIdToRankMap }: PageData) =>
      summary(
        amountWonLoss.map(({ userId, _sum }) => ({
          userId,
          rank: userIdToRankMap.get(userId)!,
          score: _sum.resultWonLoss,
        })),
      );

    expect(summary(figures.results)).toEqual(fromPage(week));
    // Cat has only ever missed, so the season standings do not list them.
    expect(summary(figures.overall)).toEqual(fromPage(season));
    expect(figures.overall.map(row => [row.name, row.label])).toEqual([
      ['ann', '1040'],
      ['dee', '1040'],
      ['bob', '950'],
    ]);
    expect(figures.breakdown).toMatchObject({
      rows: [
        { team: 'home -3.5', amount: 40, bettors: 1, result: 'Covered' },
        { team: 'away +3.5', amount: 10, bettors: 1, result: 'Lost' },
      ],
    });
  });

  it('matches the Locks standings pages', async () => {
    await locksWeek(1, { ann: 'win', bob: 'win', cat: 'loss' });
    await locksWeek(2, { ann: 'win', bob: 'loss', dee: 'win' });
    const figures = await weekly('LOCKS', 2);

    type PageData = {
      userIdToPointsMap: Map<string, number>;
      userIdToRankMap: Map<string, number>;
    };
    const fromPage = ({ userIdToPointsMap, userIdToRankMap }: PageData) =>
      summary(
        [...userIdToPointsMap].map(([userId, score]) => ({
          userId,
          score,
          rank: userIdToRankMap.get(userId)!,
        })),
      );

    expect(summary(figures.results)).toEqual(
      fromPage(await page(locksWeekPage, 2)),
    );
    expect(summary(figures.overall)).toEqual(
      fromPage(await page(locksSeasonPage)),
    );
  });

  it('matches the DFS Survivor standings pages', async () => {
    await dfsWeek(1, { ann: 100.5, bob: 90, cat: null });
    await dfsWeek(2, { ann: 80, bob: 120.25, cat: null, dee: 120.25 });
    const figures = await weekly('DFS_SURVIVOR', 2);

    const week = await page(dfsWeekPage, 2);
    const season = await page(dfsSeasonPage);
    type WeekRow = { userId: string; points: number };
    expect(summary(figures.results)).toEqual(
      summary(
        week.totalPoints.map((row: WeekRow) => ({
          userId: row.userId,
          score: row.points,
          rank: week.userIdToRankMap.get(row.userId),
        })),
      ),
    );
    expect(summary(figures.overall)).toEqual(
      summary(
        season.rows.map((row: WeekRow & { rank: number }) => ({
          ...row,
          score: row.points,
        })),
      ),
    );
    // Both who tied for the week, with their lineups.
    expect(figures.breakdown).toMatchObject({
      kind: 'lineups',
      lineups: [
        { member: { name: 'bob' }, players: [{ slot: 'QB1', points: 120.25 }] },
        { member: { name: 'dee' }, players: [{ slot: 'QB1', points: 120.25 }] },
      ],
    });
  });

  it('stops overall at the writeup’s own week', async () => {
    await qbWeek(1, { ann: [10, 0], bob: [20, 0] });
    await qbWeek(2, { ann: [15, 0], bob: [1, 0] });
    await qbWeek(3, { ann: [0, 0], bob: [50, 0] });
    await poolWeek(1, { ann: 10, bob: 20 });
    await poolWeek(2, { ann: 15, bob: -10 });
    await poolWeek(3, { ann: -100, bob: 100 });
    await locksWeek(1, { ann: 'win', bob: 'loss' });
    await locksWeek(2, { ann: 'win', bob: 'loss' });
    await locksWeek(3, { ann: 'loss', bob: 'win' });
    await dfsWeek(1, { ann: 10, bob: 20 });
    await dfsWeek(2, { ann: 15, bob: 1 });
    await dfsWeek(3, { ann: 0, bob: 50 });

    const expected = {
      QB_STREAMING: ['25.00', '21.00'],
      SPREAD_POOL: ['1025', '1010'],
      LOCKS: ['2', '0'],
      DFS_SURVIVOR: ['25.00', '21.00'],
    };
    for (const game of Object.keys(expected) as (keyof typeof expected)[]) {
      const { overall } = await weekly(game, 2);
      expect(overall.map(row => [row.name, row.label])).toEqual([
        ['ann', expected[game][0]],
        ['bob', expected[game][1]],
      ]);
    }

    // Ann was second after week 1, except in Locks.
    const { overall } = await weekly('QB_STREAMING', 2);
    expect(overall.map(row => row.previousRank)).toEqual([2, 1]);
  });

  it('counts only a member’s best twelve QB Streaming weeks', async () => {
    // Every week reuses the one game: only the week's own number matters here.
    for (let week = 1; week <= 14; week++) {
      gameIds.set(week, gameIds.get(1)!);
      await qbWeek(week, { ann: [week, 0] });
    }

    // Weeks 2 to 13, the best twelve of the first thirteen.
    expect((await weekly('QB_STREAMING', 13)).overall[0].score).toBe(90);
  });

  it('keeps a pick whose game has not kicked off out of the figures', async () => {
    await prisma.nFLGame.update({
      where: { id: gameIds.get(3) },
      data: { gameStartTime: new Date(Date.now() + 86_400_000) },
    });
    await qbWeek(3, { ann: [12, 34] }, false);

    const loaded = await getWriteupFigures({
      game: 'QB_STREAMING',
      year: YEAR,
      week: 3,
    });

    expect(loaded?.figures.notReady).toBe('Week 3 has not been scored yet.');
    expect(JSON.stringify(loaded)).not.toContain('std12');
    expect(JSON.stringify(loaded)).not.toContain('deep34');
  });

  it('has nothing for a week the game does not have', async () => {
    expect(
      await getWriteupFigures({ game: 'LOCKS', year: YEAR, week: 2 }),
    ).toBeNull();
    expect(
      await getWriteupFigures({ game: 'SURVIVOR', year: YEAR, week: 2 }),
    ).toBeNull();
  });

  describe('what is left to write up', () => {
    const writeup = (
      game: 'QB_STREAMING' | 'LOCKS' | 'SURVIVOR',
      week: number,
      state: 'DRAFT' | 'POSTED' | 'SKIPPED',
    ) =>
      prisma.writeup.create({
        data: { game, year: YEAR, week, state, text: 'Hi' },
      });

    /** A pool where Ann outlasts Bob, who goes out in `decided`. */
    const survivorPool = (decided: number) =>
      prisma.survivorPool.create({
        data: {
          year: YEAR,
          name: 'Survivor',
          source: 'SLEEPER',
          externalId: 'pool',
          startWeek: 1,
          isComplete: true,
          lastSyncedAt: new Date(),
          entries: {
            create: [
              {
                externalId: '1',
                userId: 'ann',
                finish: 1,
                survivedWeek: decided,
                picks: {
                  create: Array.from({ length: decided }, (_, i) => ({
                    week: i + 1,
                    team: 'KC',
                    result: 'WIN' as const,
                  })),
                },
              },
              {
                externalId: '2',
                userId: 'bob',
                finish: 2,
                eliminatedWeek: decided,
              },
            ],
          },
        },
      });

    it('counts each game’s newest scored week, skipped ones as done', async () => {
      expect(await getWriteupProgress(YEAR)).toBeNull();

      await qbWeek(2, { ann: [1, 1] });
      await qbWeek(3, { ann: [1, 1] }, false);
      await locksWeek(1, { ann: 'win' });
      await locksWeek(2, { ann: 'win' });
      await dfsWeek(2, { ann: 5 });
      await writeup('LOCKS', 1, 'POSTED');
      await writeup('QB_STREAMING', 2, 'DRAFT');
      expect(await getWriteupProgress(YEAR)).toEqual({
        week: 2,
        done: 0,
        total: 3,
      });

      await writeup('LOCKS', 2, 'SKIPPED');
      await prisma.writeup.updateMany({
        where: { game: 'QB_STREAMING' },
        data: { state: 'POSTED' },
      });
      expect(await getWriteupProgress(YEAR)).toMatchObject({
        done: 2,
        total: 3,
      });

      // One deleted in Discord needs posting again.
      await prisma.writeup.updateMany({
        where: { game: 'QB_STREAMING' },
        data: { messagesGone: true },
      });
      expect(await getWriteupProgress(YEAR)).toMatchObject({
        done: 1,
        total: 3,
      });
    });

    it('counts Survivor only while a pool is running', async () => {
      await survivorPool(3);
      expect(await getWriteupProgress(YEAR)).toEqual({
        week: 3,
        done: 0,
        total: 1,
      });

      await prisma.survivorPool.deleteMany();
      await survivorPool(2);
      expect(await getWriteupProgress(YEAR)).toBeNull();
      // Its weeks can still be written up.
      expect(
        (await getWriteupOverview(YEAR)).map(({ week, games }) => [
          week,
          games.map(({ game, scored, status }) => [game, scored, status]),
        ]),
      ).toEqual([
        [2, [['SURVIVOR', true, 'notStarted']]],
        [1, [['SURVIVOR', true, 'notStarted']]],
      ]);
    });
  });
});
