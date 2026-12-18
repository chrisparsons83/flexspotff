/**
 * The Parlay tab's queries, the champion badge and the dashboard's standing,
 * against the test database.
 * The 2026 season is the playoffs only, so it is over once the Super Bowl is
 * scored, and not before.
 */
import {
  countParlayTitles,
  getFieldParlays,
  getParlayProfile,
} from './parlay.server';
import { getProfileSummary } from './summary.server';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { parlayStanding } from '~/libs/dashboard/week';
import type { ParlayLegResult, ParlayResult } from '~/libs/parlay/odds';
import { truncateDB } from '~/utils/vitest';

const KICKOFF = new Date('2027-01-09T18:00:00Z');

const makeUser = (name: string) =>
  prisma.user.create({
    data: {
      discordId: `discord-${name}`,
      handle: name.toLowerCase(),
      discordName: name,
      discordAvatar: '',
    },
  });

async function board() {
  const [me, ann] = await Promise.all([makeUser('Me'), makeUser('Ann')]);
  const [home, away] = await Promise.all(
    ['Detroit Lions', 'Chicago Bears'].map(name =>
      prisma.nFLTeam.create({
        data: { sleeperId: name, name, location: name, mascot: name },
      }),
    ),
  );
  const game = await prisma.nFLGame.create({
    data: {
      sleeperGameId: 'g1',
      status: 'complete',
      gameStartTime: KICKOFF,
      year: 2026,
      week: 19,
      homeTeamId: home.id,
      awayTeamId: away.id,
      homeTeamScore: 24,
      awayTeamScore: 17,
    },
  });
  // Every playoff round is open; only the Wild Card is scored so far. Week 15
  // is a stray: 2026 has no regular season, so nothing may count it.
  const weeks = new Map<number, string>();
  for (const weekNumber of [15, 19, 20, 21, 22]) {
    const week = await prisma.parlayWeek.create({
      data: {
        year: 2026,
        weekNumber,
        isOpen: true,
        isWeekScored: weekNumber === 19,
      },
    });
    weeks.set(weekNumber, week.id);
  }

  let lines = 0;
  const parlay = async (
    userId: string,
    slot: number,
    result: ParlayResult,
    decimalOdds: number,
    legResults: ParlayLegResult[],
    weekNumber = 19,
  ) => {
    const parlayWeekId = weeks.get(weekNumber)!;
    const legs = [];
    for (const legResult of legResults) {
      const n = lines++;
      legs.push(
        await prisma.parlayLine.create({
          data: {
            parlayWeekId,
            nflGameId: game.id,
            oddsApiEventId: 'event-1',
            bookmaker: 'draftkings',
            market: 'h2h',
            selection: 'Detroit Lions',
            priceAmerican: 150,
            group: `group-${n}`,
            groupLabel: 'Moneyline',
            label: 'Detroit Lions',
            result: legResult,
          },
        }),
      );
    }
    return prisma.parlay.create({
      data: {
        userId,
        parlayWeekId,
        slot,
        decimalOdds,
        locksAt: KICKOFF,
        result,
        legs: { create: legs.map(line => ({ lineId: line.id })) },
      },
    });
  };

  /** Scores the Divisional round through the Super Bowl. */
  const scoreSuperBowl = () =>
    prisma.parlayWeek.updateMany({
      where: { id: { in: [20, 21, 22].map(week => weeks.get(week)!) } },
      data: { isWeekScored: true },
    });

  return { me, ann, parlay, scoreSuperBowl };
}

describe('the Parlay tab', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('has nothing for a member whose parlays are not graded yet', async () => {
    const { me, parlay } = await board();
    await parlay(me.id, 1, 'PENDING', 6.25, ['WON', 'PENDING'], 20);

    expect(await getParlayProfile(me.id)).toEqual({ hasPlayed: false });
    expect((await getProfileSummary(me.id))!.contestsPlayed).not.toContain(
      'parlay',
    );
  });

  it('shows graded parlays only, ranked against the whole field', async () => {
    const { me, ann, parlay } = await board();
    await parlay(me.id, 1, 'WON', 6.25, ['WON', 'WON']);
    await parlay(me.id, 2, 'LOST', 6.25, ['WON', 'LOST']);
    await parlay(me.id, 3, 'VOID', 1, ['VOID', 'PUSH']);
    await parlay(ann.id, 1, 'WON', 11, ['WON', 'WON']);
    // Still being played: it must not show anywhere.
    await parlay(me.id, 1, 'PENDING', 100, ['WON', 'PENDING'], 20);

    const profile = await getParlayProfile(me.id);
    if (!profile.hasPlayed) throw new Error('expected a profile');

    expect(profile.log.map(row => [row.weekNumber, row.slot])).toEqual([
      [19, 1],
      [19, 2],
      [19, 3],
    ]);
    expect(profile.seasons).toMatchObject([
      {
        year: 2026,
        inProgress: true,
        finish: { rank: 2, fieldSize: 2 },
        hitRank: { rank: 2, fieldSize: 2 },
        hitRate: 0.5,
        voidedParlays: 1,
        averageOdds: 525,
        hits: 1,
        misses: 1,
        longestHit: { americanOdds: 525 },
      },
    ]);
    // 6.25 and 6.25 for me (the void has no odds), 11 for Ann.
    expect(profile.career.fieldAverageOdds).toBe(683);
    expect(profile.career.fieldHitRate).toBeCloseTo(2 / 3);
    expect(profile.log[0].legs).toHaveLength(2);
    expect((await getProfileSummary(me.id))!.contestsPlayed).toContain(
      'parlay',
    );
  });
});

describe('the Parlay Challenge champion', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('is crowned once the Super Bowl is scored, and not on Wild Card weekend', async () => {
    const { me, ann, parlay, scoreSuperBowl } = await board();
    await parlay(me.id, 1, 'WON', 11, ['WON', 'WON']);
    await parlay(ann.id, 1, 'WON', 6.25, ['WON', 'WON']);

    expect(await countParlayTitles(me.id)).toBe(0);
    expect(
      (await getProfileSummary(me.id))!.badges.map(badge => badge.key),
    ).not.toContain('parlay-champion');

    await scoreSuperBowl();

    expect(await countParlayTitles(me.id)).toBe(1);
    expect(await countParlayTitles(ann.id)).toBe(0);
    expect(
      (await getProfileSummary(me.id))!.badges.find(
        badge => badge.key === 'parlay-champion',
      ),
    ).toMatchObject({ label: 'Parlay Challenge Champion', tier: 1 });
  });

  it('is shared by hits level on every tiebreaker', async () => {
    const { me, ann, parlay, scoreSuperBowl } = await board();
    await parlay(me.id, 1, 'WON', 11, ['WON', 'WON']);
    await parlay(ann.id, 1, 'WON', 11, ['WON', 'WON']);
    await scoreSuperBowl();

    expect(await countParlayTitles(me.id)).toBe(1);
    expect(await countParlayTitles(ann.id)).toBe(1);
  });

  it('ignores a week the season does not have', async () => {
    const { me, ann, parlay, scoreSuperBowl } = await board();
    await parlay(me.id, 1, 'WON', 11, ['WON', 'WON']);
    await parlay(ann.id, 1, 'WON', 500, ['WON', 'WON'], 15);
    // The stray week is still open and unscored; the season is over anyway.
    await scoreSuperBowl();

    expect(await countParlayTitles(me.id)).toBe(1);
    expect(await countParlayTitles(ann.id)).toBe(0);
    expect(await getParlayProfile(ann.id)).toEqual({ hasPlayed: false });
    const profile = await getParlayProfile(me.id);
    if (!profile.hasPlayed) throw new Error('expected a profile');
    expect(profile.seasons[0].finish).toMatchObject({ rank: 1, fieldSize: 1 });
  });
});

describe('the dashboard’s Parlay standing', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('is the profile’s finish, from the weeks the season has', async () => {
    const { me, ann, parlay } = await board();
    await parlay(ann.id, 1, 'WON', 11, ['WON', 'WON']);
    await parlay(ann.id, 2, 'WON', 9, ['WON', 'WON']);
    await parlay(me.id, 1, 'WON', 6.25, ['WON', 'WON']);
    // A 2026 regular season week: neither the profile nor the dashboard counts it.
    await parlay(me.id, 2, 'WON', 500, ['WON', 'WON'], 15);

    const hits = await getFieldParlays([2026], 'WON');
    expect(hits.map(hit => hit.weekNumber)).toEqual([19, 19, 19]);

    const profile = await getParlayProfile(me.id);
    if (!profile.hasPlayed) throw new Error('expected a profile');
    const standing = parlayStanding(hits, me.id, 2026, null);
    expect(standing).toMatchObject({ rank: 2, of: 2, total: '+525' });
    expect(profile.seasons[0].finish).toMatchObject({
      rank: standing!.rank,
      fieldSize: standing!.of,
    });
  });
});
