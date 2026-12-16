import {
  syncD12LeagueSeason,
  syncD12Season,
  syncD12Week,
} from './d12-sync.server';
import type { D12League } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import * as sleeper from '~/libs/sleeper/api.server';
import type { SleeperMatchupJson } from '~/libs/sleeper/schemas';
import * as syncs from '~/libs/syncs.server';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/libs/sleeper/api.server');
vi.mock('~/libs/syncs.server');

const api = vi.mocked(sleeper);

const HOUR = 60 * 60 * 1000;

const matchup = (
  rosterId: number,
  points: number,
): SleeperMatchupJson[number] => ({
  roster_id: rosterId,
  points,
  matchup_id: null,
  starters: [`s${rosterId}`],
  starters_points: [points],
  // A whole roster's points, so a best-ball league can be scored from them
  // once the players below have positions.
  players_points: { qb1: 20, rb1: 9, rb2: 11, wr1: 12, te1: 3 },
});

function mockSleeper() {
  api.getLeagueInfo.mockResolvedValue({
    name: 'D12 One',
    season: '2026',
    total_rosters: 2,
    roster_positions: ['QB', 'RB', 'WR', 'FLEX'],
    settings: { best_ball: 1 },
  });
  api.getLeagueRosterOwners.mockResolvedValue([
    { roster_id: 1, owner_id: 'owner-1' },
    { roster_id: 2, owner_id: null },
  ]);
  api.getLeagueMatchups.mockResolvedValue([matchup(1, 10), matchup(2, 8)]);
  vi.mocked(syncs.getNflState).mockResolvedValue({ week: 2 } as never);
}

/** A league as an earlier sync left it, with settings stored at `refreshedAt`. */
async function storeLeague({
  refreshedAt,
  bestBall = false,
  rosterOwners = { '1': 'owner-1' },
}: {
  refreshedAt: Date | null;
  bestBall?: boolean;
  rosterOwners?: Record<string, string> | null;
}): Promise<D12League> {
  const season = await prisma.d12Season.upsert({
    where: { year: 2026 },
    update: {},
    create: { year: 2026 },
  });
  await prisma.player.createMany({
    data: [
      {
        sleeperId: 'qb1',
        position: 'QB',
        firstName: 'Q',
        lastName: 'B',
        fullName: 'Q B',
      },
      {
        sleeperId: 'rb1',
        position: 'RB',
        firstName: 'R',
        lastName: 'B',
        fullName: 'R B',
      },
      {
        sleeperId: 'rb2',
        position: 'RB',
        firstName: 'R',
        lastName: 'C',
        fullName: 'R C',
      },
      {
        sleeperId: 'wr1',
        position: 'WR',
        firstName: 'W',
        lastName: 'B',
        fullName: 'W B',
      },
      {
        sleeperId: 'te1',
        position: 'TE',
        firstName: 'T',
        lastName: 'B',
        fullName: 'T B',
      },
    ],
  });
  await prisma.user.create({
    data: {
      discordId: 'd1',
      handle: 'one',
      discordName: 'One',
      discordAvatar: '',
      discordRoles: [],
      sleeperUsers: { create: { sleeperOwnerID: 'owner-1' } },
    },
  });
  return prisma.d12League.create({
    data: {
      name: 'D12 One',
      sleeperLeagueId: 'd12-one',
      d12SeasonId: season.id,
      rosterPositions: bestBall ? ['QB', 'RB', 'WR', 'FLEX'] : [],
      bestBall,
      // Prisma's Json field rejects null, so "never stored" is left unset.
      ...(rosterOwners ? { rosterOwners } : {}),
      settingsRefreshedAt: refreshedAt,
    },
  });
}

const storedScore = async (league: D12League, week: number) =>
  prisma.d12WeekScore.findFirst({
    where: { d12LeagueId: league.id, week },
    include: { user: true },
  });

describe('syncD12Week', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  it('fetches only matchups while the stored settings are under a day old', async () => {
    const league = await storeLeague({
      refreshedAt: new Date(Date.now() - HOUR),
    });

    const errors = await syncD12Week(2026, 2);

    expect(errors).toEqual([]);
    expect(api.getLeagueMatchups).toHaveBeenCalledTimes(1);
    expect(api.getLeagueMatchups).toHaveBeenCalledWith('d12-one', 2);
    // The whole point of storing them: neither call is made on a live run.
    expect(api.getLeagueInfo).not.toHaveBeenCalled();
    expect(api.getLeagueRosterOwners).not.toHaveBeenCalled();

    const score = await storedScore(league, 2);
    expect(score?.user.handle).toBe('one');
    expect(score?.points).toBe(10);
  });

  it('fetches and stores them once they are older than a day', async () => {
    const league = await storeLeague({
      refreshedAt: new Date(Date.now() - 25 * HOUR),
    });

    const errors = await syncD12Week(2026, 2);

    expect(errors).toEqual([]);
    expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
    expect(api.getLeagueRosterOwners).toHaveBeenCalledTimes(1);

    const stored = await prisma.d12League.findUnique({
      where: { id: league.id },
    });
    expect(stored?.rosterPositions).toEqual(['QB', 'RB', 'WR', 'FLEX']);
    expect(stored?.bestBall).toBe(true);
    expect(stored?.rosterOwners).toEqual({ '1': 'owner-1' });
    expect(stored?.settingsRefreshedAt?.getTime()).toBeGreaterThan(
      league.settingsRefreshedAt?.getTime() ?? 0,
    );
    expect((await storedScore(league, 2))?.user.handle).toBe('one');
  });

  it('fetches and stores them when none were ever stored', async () => {
    const league = await storeLeague({ refreshedAt: null, rosterOwners: null });

    await syncD12Week(2026, 2);

    expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
    expect(api.getLeagueRosterOwners).toHaveBeenCalledTimes(1);
    const stored = await prisma.d12League.findUnique({
      where: { id: league.id },
    });
    expect(stored?.settingsRefreshedAt).not.toBeNull();
  });
});

describe('the weekly Full Sync', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  it('always re-reads and stores the settings, even when they are fresh', async () => {
    const league = await storeLeague({
      refreshedAt: new Date(Date.now() - HOUR),
    });

    const errors = await syncD12Season(2026);

    expect(errors).toEqual([]);
    expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
    expect(api.getLeagueRosterOwners).toHaveBeenCalledTimes(1);
    expect(api.getLeagueMatchups.mock.calls.map(call => call[1])).toEqual([
      1, 2,
    ]);
    const stored = await prisma.d12League.findUnique({
      where: { id: league.id },
    });
    expect(stored?.settingsRefreshedAt?.getTime()).toBeGreaterThan(
      league.settingsRefreshedAt?.getTime() ?? 0,
    );
  });
});

describe('the admin league sync', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await truncateDB();
    mockSleeper();
  });

  it('always re-reads and stores the settings, even when they are fresh', async () => {
    const league = await storeLeague({
      refreshedAt: new Date(Date.now() - HOUR),
    });

    const errors = await syncD12LeagueSeason(league, 2);

    expect(errors).toEqual([]);
    expect(api.getLeagueInfo).toHaveBeenCalledTimes(1);
    expect(api.getLeagueRosterOwners).toHaveBeenCalledTimes(1);
    const stored = await prisma.d12League.findUnique({
      where: { id: league.id },
    });
    expect(stored?.settingsRefreshedAt?.getTime()).toBeGreaterThan(
      league.settingsRefreshedAt?.getTime() ?? 0,
    );
  });
});
