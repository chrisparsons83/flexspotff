import {
  syncActiveGuillotineLeagues,
  syncGuillotineLeague,
} from './sync.server';
import type { GuillotineLeague } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import * as sleeper from '~/libs/sleeper/api.server';
import type {
  SleeperMatchupJson,
  SleeperTransaction,
} from '~/libs/sleeper/schemas';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/libs/sleeper/api.server');

const api = vi.mocked(sleeper);

const row = (rosterId: number, points: number): SleeperMatchupJson[number] => ({
  roster_id: rosterId,
  points,
  matchup_id: null,
  starters: [`s${rosterId}`],
  starters_points: [points],
  players: ['p1'],
});

const transaction = (id: string, leg: number): SleeperTransaction => ({
  type: 'waiver',
  status: 'complete',
  transaction_id: id,
  leg,
  creator: 'owner-1',
  roster_ids: [1],
  settings: { waiver_bid: 5, seq: 1 },
  metadata: null,
  adds: { p9: 1 },
  drops: null,
  status_updated: 1_700_000_000_000,
});

/**
 * A native two-team league with week 2 scored and week 3 live, as Sleeper
 * has it now. Week 2 has a stat correction: roster 1 scored 112, not 110.
 */
function mockSleeper() {
  api.getLeagueInfo.mockResolvedValue({
    name: 'The Guillotine',
    season: '2026',
    status: 'in_season',
    total_rosters: 2,
    settings: { last_scored_leg: 2, waiver_budget: 100 },
  });
  api.getGuillotineRosters.mockResolvedValue([
    {
      roster_id: 1,
      owner_id: 'owner-1',
      players: ['p1'],
      starters: ['s1'],
      settings: { waiver_budget_used: 7 },
    },
    // Sleeper lost this roster's owner; an admin assigned it by hand.
    {
      roster_id: 2,
      owner_id: null,
      players: ['p1'],
      starters: ['s2'],
      settings: null,
    },
  ]);
  const weeks: Record<number, SleeperMatchupJson> = {
    1: [row(1, 100), row(2, 90)],
    2: [row(1, 112), row(2, 70)],
    3: [row(1, 20), row(2, 10)],
  };
  api.getLeagueMatchups.mockImplementation(async (_id, week) => weeks[week]);
  api.getLeagueTransactions.mockImplementation(async (_id, leg) => [
    transaction(`t${leg}`, leg),
  ]);
  api.getLeagueUsers.mockResolvedValue([
    { user_id: 'owner-1', display_name: 'One' },
  ] as never);
  api.getLeagueDrafts.mockResolvedValue([]);
  api.getDraftPicksWithOwners.mockResolvedValue([]);
  api.getProjections.mockResolvedValue({ s1: { rec: 2 } });
}

/** What the last Full Sync stored, an hour before now. */
async function storeLeague(name = 'The Guillotine', sleeperLeagueId = 'g1') {
  const season = await prisma.guillotineSeason.upsert({
    where: { year: 2026 },
    update: {},
    create: { year: 2026 },
  });
  const member = await prisma.user.upsert({
    where: { discordId: 'd2' },
    update: {},
    create: {
      discordId: 'd2',
      handle: 'two',
      discordName: 'Two',
      discordAvatar: '',
      discordRoles: [],
    },
  });
  const week = (week: number, points: number) => ({
    week,
    points,
    starters: ['s'],
    startingPlayerPoints: [points],
    players: ['p1'],
    starterProjections: [],
  });
  return prisma.guillotineLeague.create({
    data: {
      name,
      sleeperLeagueId,
      format: 'NATIVE',
      teamCount: 2,
      lastScoredWeek: 2,
      lastFullSyncAt: new Date(Date.now() - 60 * 60 * 1000),
      guillotineSeasonId: season.id,
      teams: {
        create: [
          {
            rosterId: 1,
            sleeperOwnerId: 'owner-1',
            sleeperDisplayName: 'One',
            draftSlot: 2,
            weekScores: {
              create: [week(1, 100), week(2, 110), week(3, 5)],
            },
          },
          {
            rosterId: 2,
            userId: member.id,
            draftSlot: 1,
            weekScores: { create: [week(1, 90), week(2, 70)] },
          },
        ],
      },
      transactions: {
        create: {
          sleeperTransactionId: 'old',
          type: 'waiver',
          status: 'complete',
          leg: 1,
          rosterIds: [1],
          processedAt: new Date(1_600_000_000_000),
        },
      },
      draftPicks: {
        create: { pickNo: 1, round: 1, rosterId: 2, sleeperId: 'p1' },
      },
    },
  });
}

const storedWeeks = async (league: GuillotineLeague, rosterId: number) =>
  (
    await prisma.guillotineWeekScore.findMany({
      where: { team: { guillotineLeagueId: league.id, rosterId } },
      orderBy: { week: 'asc' },
    })
  ).map(w => [w.week, w.points]);

describe('syncGuillotineLeague', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  describe('a Live-Week Sync from the score monitor', () => {
    it('fetches only the Live Week and the week before it', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'monitor' });

      expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([2, 3]);
      expect(api.getLeagueTransactions.mock.calls.map(c => c[1])).toEqual([
        2, 3,
      ]);
      expect(api.getProjections).toHaveBeenCalledTimes(1);
      expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
      expect(api.getGuillotineRosters).toHaveBeenCalledTimes(1);
      expect(api.getLeagueUsers).not.toHaveBeenCalled();
      expect(api.getLeagueDrafts).not.toHaveBeenCalled();
      expect(api.getDraftPicksWithOwners).not.toHaveBeenCalled();
      expect(api.getSleeperUser).not.toHaveBeenCalled();
    });

    it('keeps every week it did not fetch, and takes the correction to last week', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'monitor' });

      expect(await storedWeeks(league, 1)).toEqual([
        [1, 100],
        [2, 112],
        [3, 20],
      ]);
      expect(await storedWeeks(league, 2)).toEqual([
        [1, 90],
        [2, 70],
        [3, 10],
      ]);
    });

    it('adds transactions without deleting any, and leaves the draft alone', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'monitor' });

      const transactions = await prisma.guillotineTransaction.findMany({
        where: { guillotineLeagueId: league.id },
        orderBy: { leg: 'asc' },
      });
      expect(transactions.map(t => t.sleeperTransactionId)).toEqual([
        'old',
        't2',
        't3',
      ]);
      expect(
        await prisma.guillotineDraftPick.count({
          where: { guillotineLeagueId: league.id },
        }),
      ).toBe(1);
      const teams = await prisma.guillotineTeam.findMany({
        where: { guillotineLeagueId: league.id },
        orderBy: { rosterId: 'asc' },
      });
      expect(teams.map(t => t.draftSlot)).toEqual([2, 1]);
      expect(teams[0].waiverBudgetUsed).toBe(7);
    });

    it('keeps a hand-assigned owner', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'monitor' });

      const team = await prisma.guillotineTeam.findFirst({
        where: { guillotineLeagueId: league.id, rosterId: 2 },
        include: { user: true },
      });
      expect(team?.user?.handle).toBe('two');
    });

    it('keeps the stored rows for a week missing a team, and warns', async () => {
      const league = await storeLeague();
      api.getLeagueMatchups.mockImplementation(async (_id, week) =>
        week === 2 ? [row(1, 0)] : [row(1, 20), row(2, 10)],
      );

      const { warnings } = await syncGuillotineLeague(league, {
        trigger: 'monitor',
      });

      expect(await storedWeeks(league, 1)).toEqual([
        [1, 100],
        [2, 110],
        [3, 20],
      ]);
      expect(warnings).toEqual([
        'Sleeper sent no week 2 row for roster 2, so the stored scores were kept.',
      ]);
    });
  });

  describe('a Full Sync', () => {
    it('is what an admin Sync does, and it is recorded', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'admin' });

      expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([
        1, 2, 3,
      ]);
      expect(api.getLeagueUsers).toHaveBeenCalledTimes(1);
      expect(api.getLeagueDrafts).toHaveBeenCalledTimes(1);
      const stored = await prisma.guillotineLeague.findUnique({
        where: { id: league.id },
      });
      expect(stored?.lastFullSyncAt?.getTime()).toBeGreaterThan(
        league.lastFullSyncAt?.getTime() ?? 0,
      );
    });

    it('does not move lastFullSyncAt on a Live-Week Sync', async () => {
      const league = await storeLeague();

      await syncGuillotineLeague(league, { trigger: 'monitor' });

      const stored = await prisma.guillotineLeague.findUnique({
        where: { id: league.id },
      });
      expect(stored?.lastFullSyncAt).toEqual(league.lastFullSyncAt);
    });
  });
});

describe('syncActiveGuillotineLeagues', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  it('fetches projections once for every league on the same week', async () => {
    await storeLeague('One', 'g1');
    await storeLeague('Two', 'g2');

    await syncActiveGuillotineLeagues(2026, { trigger: 'monitor' });

    expect(api.getProjections).toHaveBeenCalledTimes(1);
    expect(api.getProjections).toHaveBeenCalledWith(2026, 3);
  });

  it('keeps the stored projections when the fetch fails', async () => {
    const league = await storeLeague();
    await prisma.guillotineWeekScore.updateMany({
      where: { week: 3, team: { guillotineLeagueId: league.id } },
      data: { starters: ['s1'], starterProjections: [9] },
    });
    api.getProjections.mockRejectedValue(new Error('timed out'));

    const messages = await syncActiveGuillotineLeagues(2026, {
      trigger: 'monitor',
    });

    const week3 = await prisma.guillotineWeekScore.findFirst({
      where: { week: 3, team: { guillotineLeagueId: league.id, rosterId: 1 } },
    });
    expect(week3?.starterProjections).toEqual([9]);
    expect(messages).toEqual([
      '"The Guillotine": Week 3 projections could not be loaded (timed out), so the chop line shows points only.',
    ]);
  });

  it('does a Full Sync when an admin resyncs', async () => {
    await storeLeague();

    await syncActiveGuillotineLeagues(2026, { trigger: 'admin' });

    expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([1, 2, 3]);
  });
});
