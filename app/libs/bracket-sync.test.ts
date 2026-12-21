import { syncLeagueBrackets } from './bracket-sync.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import type { SleeperBracketEntry } from '~/libs/bracket';
import { getSeasonState } from '~/models/seasonState.server';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/models/seasonState.server', () => ({ getSeasonState: vi.fn() }));

/*
 * A six-team bracket before a single game has been played: two byes, two
 * first-round games, two semifinals, a final and a third-place game. Rosters
 * 1-6 are the teams.
 */
const projected: SleeperBracketEntry[] = [
  { r: 1, m: 1, t1: 3, t2: 6 },
  { r: 1, m: 2, t1: 4, t2: 5 },
  { r: 2, m: 3, t1: 1, t2: null, t2_from: { w: 1 } },
  { r: 2, m: 4, t1: 2, t2: null, t2_from: { w: 2 } },
  {
    r: 3,
    m: 5,
    t1: null,
    t2: null,
    t1_from: { w: 3 },
    t2_from: { w: 4 },
    p: 1,
  },
  {
    r: 3,
    m: 6,
    t1: null,
    t2: null,
    t1_from: { l: 3 },
    t2_from: { l: 4 },
    p: 3,
  },
];

describe('syncLeagueBrackets', () => {
  const realFetch = globalThis.fetch;
  let winners: SleeperBracketEntry[] | null;
  let losers: SleeperBracketEntry[] | null;
  let fetched: string[];
  let leagueId: string;

  const reply = (body: unknown, status = 200) => ({
    ok: status < 400,
    status,
    json: async () => body,
  });

  const sync = async () => {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    return syncLeagueBrackets(league!);
  };

  const stored = (bracket: 'WINNERS' | 'LOSERS') =>
    prisma.playoffGame.findMany({
      where: { leagueId, bracket },
      orderBy: { matchupId: 'asc' },
    });

  const regularSeasonOver = () =>
    vi.mocked(getSeasonState).mockResolvedValue({
      inProgressYear: 2026,
      settledWeek: 14,
    });
  const regularSeasonOn = () =>
    vi.mocked(getSeasonState).mockResolvedValue({
      inProgressYear: 2026,
      settledWeek: 5,
    });

  beforeEach(async () => {
    await truncateDB();
    vi.resetAllMocks();
    fetched = [];
    winners = projected;
    losers = null;
    globalThis.fetch = (async (url: string) => {
      fetched.push(url);
      return reply(url.endsWith('winners_bracket') ? winners : losers);
    }) as never;

    const league = await prisma.league.create({
      data: {
        year: 2026,
        name: 'Champions',
        sleeperLeagueId: 'sleeper-champions',
        sleeperDraftId: 'draft-champions',
        tier: 1,
        isActive: true,
        playoffWeekStart: 15,
      },
    });
    leagueId = league.id;
    for (let rosterId = 1; rosterId <= 6; rosterId++) {
      await prisma.team.create({
        data: {
          leagueId,
          rosterId,
          sleeperOwnerId: `owner-${rosterId}`,
          wins: 0,
          losses: 0,
          ties: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        },
      });
    }
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('stores the bracket once the regular season is over, decided or not', async () => {
    regularSeasonOver();

    expect(await sync()).toBe(6);

    const games = await stored('WINNERS');
    expect(games.map(game => game.matchupId)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(games.every(game => game.winningTeamId === null)).toBe(true);

    const teams = await prisma.team.findMany({ where: { leagueId } });
    const rosterOf = (id: string | null) =>
      teams.find(team => team.id === id)?.rosterId ?? null;
    expect(rosterOf(games[0].topTeamId)).toBe(3);
    expect(rosterOf(games[0].bottomTeamId)).toBe(6);
    expect(rosterOf(games[2].topTeamId)).toBe(1);
  });

  it('stores which game feeds each side', async () => {
    regularSeasonOver();

    await sync();

    const final = (await stored('WINNERS')).find(game => game.matchupId === 5);
    expect(final).toMatchObject({
      topFromMatchupId: 3,
      bottomFromMatchupId: 4,
    });
  });

  it('stores nothing, and does not even ask Sleeper, while the regular season is on', async () => {
    regularSeasonOn();

    expect(await sync()).toBe(0);

    expect(fetched).toEqual([]);
    expect(await stored('WINNERS')).toEqual([]);
  });

  it('leaves existing rows alone while the regular season is on', async () => {
    regularSeasonOver();
    await sync();

    regularSeasonOn();
    winners = [{ r: 1, m: 9, t1: 1, t2: 2 }];
    await sync();

    expect((await stored('WINNERS')).map(game => game.matchupId)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it('replaces what was stored, dropping games Sleeper no longer has', async () => {
    regularSeasonOver();
    await sync();

    winners = [
      { r: 1, m: 1, t1: 1, t2: 2, w: 1, l: 2 },
      { r: 2, m: 7, t1: 1, t2: 3, t1_from: { w: 1 }, p: 1 },
    ];
    await sync();

    const games = await stored('WINNERS');
    expect(games.map(game => game.matchupId)).toEqual([1, 7]);
    expect(games[0].winningTeamId).not.toBeNull();
  });

  it('leaves a bracket alone when Sleeper does not serve it', async () => {
    regularSeasonOver();
    await sync();

    winners = null;
    expect(await sync()).toBe(0);
    expect(await stored('WINNERS')).toHaveLength(6);

    globalThis.fetch = (async () => reply(null, 404)) as never;
    expect(await sync()).toBe(0);
    expect(await stored('WINNERS')).toHaveLength(6);
  });

  it('stores the losers bracket on its own side', async () => {
    regularSeasonOver();
    losers = [{ r: 1, m: 1, t1: 2, t2: 4, p: 1 }];

    await sync();

    expect(await stored('LOSERS')).toHaveLength(1);
    expect(await stored('WINNERS')).toHaveLength(6);
  });
});
