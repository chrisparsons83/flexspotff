import { syncActiveBestBallLeagues, syncBestBallLeague } from './sync.server';
import type { BestBallLeague } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import * as sleeper from '~/libs/sleeper/api.server';
import type { SleeperMatchupJson } from '~/libs/sleeper/schemas';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/libs/sleeper/api.server');

const api = vi.mocked(sleeper);

const row = (
  rosterId: number,
  playersPoints: Record<string, number>,
): SleeperMatchupJson[number] => ({
  roster_id: rosterId,
  points: 0,
  matchup_id: null,
  starters: null,
  starters_points: null,
  players: Object.keys(playersPoints),
  players_points: playersPoints,
});

const weeks: Record<number, SleeperMatchupJson> = {
  1: [row(1, { p1: 10, p2: 5, p3: 7 }), row(2, { p4: 8, p5: 4, p6: 3 })],
  2: [row(1, { p1: 12, p2: 5, p3: 7 }), row(2, { p4: 8, p5: 4, p6: 3 })],
  3: [row(1, { p1: 11, p2: 6, p3: 8 }), row(2, { p4: 9, p5: 5, p6: 4 })],
};

/** A two-team league with week 2 scored and week 3 live. */
function mockSleeper() {
  api.getLeagueInfo.mockResolvedValue({
    name: 'Best Ball',
    season: '2026',
    status: 'in_season',
    total_rosters: 2,
    roster_positions: ['QB', 'RB', 'WR'],
    settings: { last_scored_leg: 2 },
  });
  api.getGuillotineRosters.mockResolvedValue([
    {
      roster_id: 1,
      owner_id: 'owner-1',
      players: ['p1', 'p2', 'p3'],
      starters: null,
      settings: null,
    },
    // Sleeper lost this roster's owner; an admin assigned it by hand.
    {
      roster_id: 2,
      owner_id: null,
      players: ['p4', 'p5', 'p6'],
      starters: null,
      settings: null,
    },
  ]);
  api.getLeagueMatchups.mockImplementation(async (_id, week) => weeks[week]);
  api.getLeagueUsers.mockResolvedValue([
    { user_id: 'owner-1', display_name: 'One' },
  ] as never);
  api.getLeagueDrafts.mockResolvedValue([
    { draft_id: 'd1', status: 'complete' },
  ] as never);
  api.getBestBallDraftPicks.mockResolvedValue([
    {
      pick_no: 1,
      round: 1,
      draft_slot: 2,
      roster_id: 1,
      player_id: 'p1',
      picked_by: 'owner-1',
      metadata: {
        first_name: 'Q',
        last_name: 'One',
        position: 'QB',
        team: null,
      },
    },
    {
      pick_no: 2,
      round: 2,
      draft_slot: 2,
      roster_id: 1,
      player_id: 'p2',
      picked_by: 'owner-1',
      metadata: {
        first_name: 'R',
        last_name: 'One',
        position: 'RB',
        team: null,
      },
    },
    {
      pick_no: 3,
      round: 3,
      draft_slot: 2,
      roster_id: 1,
      player_id: 'p3',
      picked_by: 'owner-1',
      metadata: {
        first_name: 'W',
        last_name: 'One',
        position: 'WR',
        team: null,
      },
    },
    {
      pick_no: 4,
      round: 1,
      draft_slot: 1,
      roster_id: 2,
      player_id: 'p4',
      picked_by: null,
      metadata: {
        first_name: 'Q',
        last_name: 'Two',
        position: 'QB',
        team: null,
      },
    },
    {
      pick_no: 5,
      round: 2,
      draft_slot: 1,
      roster_id: 2,
      player_id: 'p5',
      picked_by: null,
      metadata: {
        first_name: 'R',
        last_name: 'Two',
        position: 'RB',
        team: null,
      },
    },
    {
      pick_no: 6,
      round: 3,
      draft_slot: 1,
      roster_id: 2,
      player_id: 'p6',
      picked_by: null,
      metadata: {
        first_name: 'W',
        last_name: 'Two',
        position: 'WR',
        team: null,
      },
    },
  ]);
  api.getSleeperUser.mockResolvedValue(null);
}

/** What the last Full Sync stored, an hour before now. */
async function storeLeague(name = 'Best Ball', sleeperLeagueId = 'bb1') {
  const season = await prisma.bestBallSeason.upsert({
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
  for (const sleeperId of ['p3', 'p6']) {
    await prisma.player.upsert({
      where: { sleeperId },
      update: { position: 'WR' },
      create: {
        sleeperId,
        position: 'WR',
        firstName: 'W',
        lastName: sleeperId,
        fullName: `W ${sleeperId}`,
      },
    });
  }
  const week = (week: number, points: number) => ({
    week,
    points,
    starters: ['s'],
    startingPlayerPoints: [points],
  });
  return prisma.bestBallLeague.create({
    data: {
      name,
      sleeperLeagueId,
      teamCount: 2,
      lastScoredWeek: 2,
      lastFullSyncAt: new Date(Date.now() - 60 * 60 * 1000),
      bestBallSeasonId: season.id,
      teams: {
        create: [
          {
            rosterId: 1,
            sleeperOwnerId: 'owner-1',
            sleeperDisplayName: 'One',
            draftSlot: 2,
            pointsFor: 20 + 21,
            weekScores: { create: [week(1, 20), week(2, 21)] },
          },
          {
            rosterId: 2,
            userId: member.id,
            draftSlot: 1,
            pointsFor: 14 + 15,
            weekScores: { create: [week(1, 14), week(2, 15)] },
          },
        ],
      },
      draftPicks: {
        create: [
          {
            pickNo: 1,
            round: 1,
            draftSlot: 2,
            rosterId: 1,
            sleeperId: 'p1',
            position: 'QB',
            playerName: 'Q One',
          },
          {
            pickNo: 2,
            round: 2,
            draftSlot: 2,
            rosterId: 1,
            sleeperId: 'p2',
            position: 'RB',
            playerName: 'R One',
          },
          {
            pickNo: 3,
            round: 1,
            draftSlot: 1,
            rosterId: 2,
            sleeperId: 'p4',
            position: 'QB',
            playerName: 'Q Two',
          },
          {
            pickNo: 4,
            round: 2,
            draftSlot: 1,
            rosterId: 2,
            sleeperId: 'p5',
            position: 'RB',
            playerName: 'R Two',
          },
        ],
      },
    },
  });
}

const storedWeeks = async (league: BestBallLeague, rosterId: number) =>
  (
    await prisma.bestBallWeekScore.findMany({
      where: { team: { bestBallLeagueId: league.id, rosterId } },
      orderBy: { week: 'asc' },
    })
  ).map(w => [w.week, w.points]);

describe('syncBestBallLeague', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  describe('a Live-Week Sync from the score monitor', () => {
    it('makes only the four calls: league info, rosters, and two matchups', async () => {
      const league = await storeLeague();

      await syncBestBallLeague(league, { trigger: 'monitor' });

      expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
      expect(api.getGuillotineRosters).toHaveBeenCalledTimes(1);
      expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([2, 3]);
      expect(api.getLeagueUsers).not.toHaveBeenCalled();
      expect(api.getLeagueDrafts).not.toHaveBeenCalled();
      expect(api.getBestBallDraftPicks).not.toHaveBeenCalled();
      expect(api.getSleeperUser).not.toHaveBeenCalled();
    });

    it('keeps stored weeks, totals stored and fetched weeks, and uses stored picks and the player table for positions', async () => {
      const league = await storeLeague();

      await syncBestBallLeague(league, { trigger: 'monitor' });

      // Week 2 is replaced by Sleeper's correction; week 1 was not fetched
      // and survives; week 3 is new and scored from positions in the stored
      // draft picks (p1, p2, p4, p5) and the player table (p3, p6).
      expect(await storedWeeks(league, 1)).toEqual([
        [1, 20],
        [2, 24],
        [3, 25],
      ]);
      expect(await storedWeeks(league, 2)).toEqual([
        [1, 14],
        [2, 15],
        [3, 18],
      ]);
      const teams = await prisma.bestBallTeam.findMany({
        where: { bestBallLeagueId: league.id },
        orderBy: { rosterId: 'asc' },
      });
      expect(teams.map(t => t.pointsFor)).toEqual([69, 47]);
      expect(teams.map(t => t.draftSlot)).toEqual([2, 1]);
      expect(teams[0].finish).toBeNull();
      expect(
        await prisma.bestBallDraftPick.count({
          where: { bestBallLeagueId: league.id },
        }),
      ).toBe(4);

      const stored = await prisma.bestBallLeague.findUnique({
        where: { id: league.id },
      });
      expect(stored?.lastFullSyncAt).toEqual(league.lastFullSyncAt);
    });

    it('keeps a hand-assigned owner', async () => {
      const league = await storeLeague();

      await syncBestBallLeague(league, { trigger: 'monitor' });

      const team = await prisma.bestBallTeam.findFirst({
        where: { bestBallLeagueId: league.id, rosterId: 2 },
        include: { user: true },
      });
      expect(team?.sleeperOwnerId).toBeNull();
      expect(team?.user?.handle).toBe('two');
    });

    it('keeps the stored rows for a week missing a team, and warns', async () => {
      const league = await storeLeague();
      api.getLeagueMatchups.mockImplementation(async (_id, week) =>
        week === 2
          ? [row(1, { p1: 12, p2: 5, p3: 7 })]
          : [weeks[week][0], weeks[week][1]],
      );

      const { warnings } = await syncBestBallLeague(league, {
        trigger: 'monitor',
      });

      expect(await storedWeeks(league, 1)).toEqual([
        [1, 20],
        [2, 21],
        [3, 25],
      ]);
      expect(warnings).toEqual([
        'Sleeper sent no week 2 row for roster 2, so the stored scores were kept.',
      ]);
    });
  });

  describe('a Full Sync', () => {
    it('is what an admin Sync does, and it is recorded', async () => {
      const league = await storeLeague();

      await syncBestBallLeague(league, { trigger: 'admin' });

      expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([
        1, 2, 3,
      ]);
      expect(api.getLeagueUsers).toHaveBeenCalledTimes(1);
      expect(api.getLeagueDrafts).toHaveBeenCalledTimes(1);
      expect(api.getBestBallDraftPicks).toHaveBeenCalledTimes(1);
      const stored = await prisma.bestBallLeague.findUnique({
        where: { id: league.id },
      });
      expect(stored?.lastFullSyncAt?.getTime()).toBeGreaterThan(
        league.lastFullSyncAt?.getTime() ?? 0,
      );
    });
  });
});

describe('syncActiveBestBallLeagues', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  it('does a Full Sync when an admin resyncs', async () => {
    await storeLeague();

    await syncActiveBestBallLeagues(2026, { trigger: 'admin' });

    expect(api.getLeagueMatchups.mock.calls.map(c => c[1])).toEqual([1, 2, 3]);
  });
});
