import {
  type CupGameRow,
  type CupGameSide,
  buildMemberWeek,
  cupFacts,
  type MemberWeekFacts,
  parlayIsLast,
  parlayStanding,
  placeAndScore,
  pointsLeague,
} from './week';
import { describe, expect, it } from 'vitest';
import type { ProjectedScore } from '~/libs/dfs-survivor/projection';
import type { FieldParlay } from '~/models/profile/parlayProfile';

const nothing: MemberWeekFacts = {
  year: 2026,
  league: null,
  cup: null,
  guillotine: [],
  qbStreaming: null,
  spreadPool: null,
  locks: null,
  parlay: null,
  dfsSurvivor: null,
  standings: {},
  survivor: [],
  d12: null,
  bestBall: null,
  fSquared: { isOpen: false, hasEntry: false },
  registration: { isOpen: false, isRegistered: false },
};

const openWeek = (picks: number) => ({
  id: 'week-5',
  week: 5,
  isOpen: true,
  isScored: false,
  picks,
});

describe('buildMemberWeek', () => {
  it('lists nothing for a member in nothing', () => {
    expect(buildMemberWeek(nothing)).toEqual({ rows: [] });
  });

  it('says how last week went and who is next in the league', () => {
    const {
      rows: [row],
    } = buildMemberWeek({
      ...nothing,
      league: {
        name: 'Admiral',
        hasScores: true,
        lastWeek: {
          week: 4,
          points: 120.5,
          opponentPoints: 99.25,
          opponent: 'Herbal',
        },
        thisWeek: { week: 5, opponent: 'Jom' },
      },
    });
    expect(row).toMatchObject({
      section: 'Leagues',
      lastWeek: 'Won 120.50 to 99.25 against Herbal',
      thisWeek: 'Week 5 against Jom',
      href: '/leagues/2026/admiral/matchups',
    });
  });

  it('links to the league, not its matchups, before any week is scored', () => {
    const {
      rows: [row],
    } = buildMemberWeek({
      ...nothing,
      league: {
        name: 'Admiral',
        hasScores: false,
        lastWeek: null,
        thisWeek: { week: 1, opponent: 'Jom' },
      },
    });
    expect(row.href).toBe('/leagues/2026/admiral');
  });

  it('flags an open week with no picks, linking to its entry', () => {
    const { rows } = buildMemberWeek({ ...nothing, spreadPool: openWeek(0) });
    expect(rows).toMatchObject([
      {
        label: 'Spread Pool',
        enterHref: '/games/spread-pool/entries/week-5',
      },
    ]);
  });

  it('lists a game to enter even if the member has never played it', () => {
    const { rows } = buildMemberWeek({ ...nothing, locks: openWeek(0) });
    expect(rows.map(row => [row.label, row.standing])).toEqual([
      ['Locks Challenge', null],
    ]);
  });

  it('flags nothing once picks are in, or before the week opens', () => {
    const { rows } = buildMemberWeek({
      ...nothing,
      qbStreaming: openWeek(2),
      locks: { ...openWeek(0), isOpen: false },
    });
    expect(rows.map(row => [row.label, row.enterHref])).toEqual([
      ['QB Streaming', null],
    ]);
  });

  it('says where this week’s entry stands when there is nothing to enter', () => {
    const entry = (week: Parameters<typeof buildMemberWeek>[0]['locks']) =>
      buildMemberWeek({ ...nothing, locks: week, standings: { locks: played } })
        .rows[0]?.entry;
    const played = {
      rank: 1,
      of: 2,
      total: '6',
      lastWeek: null,
      lastWeekRank: null,
    };
    // A scored week stays marked open, so it is waiting on the next one.
    expect(entry({ ...openWeek(2), isScored: true })).toBe('Not Open Yet');
    expect(entry({ ...openWeek(0), isOpen: false })).toBe('Not Open Yet');
    expect(entry({ ...openWeek(2), isOpen: false })).toBe('Entered');
    expect(entry(openWeek(2))).toBe('Entered');
    expect(entry(openWeek(0))).toBeNull();
    // Nothing follows the last week.
    expect(entry({ ...openWeek(2), week: 17, isScored: true })).toBeNull();
  });

  it('calls a lone survivor pool Survivor, and names them when there are more', () => {
    const pool = (poolId: string) => ({ poolId, name: poolId, alive: true });
    const labels = (survivor: MemberWeekFacts['survivor']) =>
      buildMemberWeek({ ...nothing, survivor }).rows.map(row => row.label);
    expect(labels([pool('Part 1')])).toEqual(['Survivor']);
    expect(labels([pool('Part 1'), pool('Part 2')])).toEqual([
      'Part 1',
      'Part 2',
    ]);
  });

  it('shows where the member stands in each game they have played', () => {
    const { rows } = buildMemberWeek({
      ...nothing,
      standings: {
        spreadPool: {
          rank: 3,
          of: 24,
          total: '1240',
          lastWeek: '+40',
          lastWeekRank: 5,
        },
        locks: {
          rank: 11,
          of: 18,
          total: '4',
          lastWeek: null,
          lastWeekRank: null,
        },
      },
    });
    expect(
      rows.map(row => [
        row.label,
        row.standing,
        row.season,
        row.lastWeek,
        row.lastWeekPlace,
      ]),
    ).toEqual([
      ['Spread Pool', '3rd', '1240', '+40', '5th'],
      ['Locks Challenge', '11th', '4', null, null],
    ]);
  });

  it('shows a DFS Survivor week’s projected score once a pick kicks off', () => {
    const entry = (projectedScore: ProjectedScore | null) =>
      buildMemberWeek({
        ...nothing,
        dfsSurvivor: { week: 11, entries: 11, isLocked: false, projectedScore },
      }).rows[0]?.entry;

    expect(entry(null)).toBe('Entered');
    expect(entry({ points: 42.3, projected: 98.14 })).toBe('42.30 / 98.1');
  });

  // Once Monday night's game kicks off the current week is the next one, but
  // the week still being played is what they want to see.
  it('keeps the DFS Survivor week in progress ahead of the next one to enter', () => {
    const [row] = buildMemberWeek({
      ...nothing,
      dfsSurvivor: {
        week: 12,
        entries: 0,
        isLocked: false,
        projectedScore: { points: 80, projected: 91.2 },
      },
    }).rows;

    expect(row?.entry).toBe('80.00 / 91.2');
    expect(row?.enterHref).toBeNull();
  });

  it('links a DFS Survivor week to enter straight to that week', () => {
    const [row] = buildMemberWeek({
      ...nothing,
      dfsSurvivor: {
        week: 12,
        entries: 0,
        isLocked: false,
        projectedScore: null,
      },
    }).rows;

    expect(row?.enterHref).toBe('/games/dfs-survivor/entries?week=12');
  });

  it('shows a game entered this week before any week is scored', () => {
    const { rows } = buildMemberWeek({ ...nothing, qbStreaming: openWeek(2) });
    expect(rows).toMatchObject([
      { label: 'QB Streaming', standing: null, href: '/games/qb-streaming' },
    ]);
  });

  it('keeps the nav order: leagues, games, side leagues', () => {
    const { rows } = buildMemberWeek({
      ...nothing,
      league: {
        name: 'Galaxy',
        hasScores: false,
        lastWeek: null,
        thisWeek: null,
      },
      guillotine: [
        { leagueId: 'g1', name: 'Chop', choppedWeek: null, finish: null },
      ],
      standings: {
        locks: {
          rank: 1,
          of: 2,
          total: '6',
          lastWeek: null,
          lastWeekRank: null,
        },
      },
      registration: { isOpen: true, isRegistered: false },
    });
    expect(rows.map(row => row.label)).toEqual([
      'Galaxy',
      '2026 registration',
      'Locks Challenge',
      'Chop',
    ]);
  });

  it('flags F² only while entries are open', () => {
    const enter = (isOpen: boolean) =>
      buildMemberWeek({
        ...nothing,
        fSquared: { isOpen, hasEntry: false },
      }).rows.map(row => [row.label, row.enterHref]);
    expect(enter(false)).toEqual([]);
    expect(enter(true)).toEqual([['F²', '/games/f-squared/entries']]);
  });

  it('puts the side leagues they are out of under the ones still going', () => {
    const { rows } = buildMemberWeek({
      ...nothing,
      guillotine: [
        { leagueId: 'g1', name: 'Chopped', choppedWeek: 3, finish: null },
        { leagueId: 'g2', name: 'Alive', choppedWeek: null, finish: null },
      ],
    });
    expect(rows.map(row => row.label)).toEqual(['Alive', 'Chopped']);
  });
});

describe('the Parlay Challenge row', () => {
  const hit = (
    userId: string,
    decimalOdds: number,
    weekNumber = 19,
  ): FieldParlay => ({
    id: `${userId}-${decimalOdds}`,
    userId,
    year: 2026,
    weekNumber,
    result: 'WON',
    decimalOdds,
    legs: 2,
  });
  // Ann has the three longest hits, and Me the fourth.
  const hits = [hit('ann', 10), hit('ann', 9), hit('ann', 8), hit('me', 7)];
  /** A scored week, as the server reads it. */
  const scoredWeek = (year: number, week: number, picks: number) => ({
    id: `week-${week}`,
    week,
    isOpen: true,
    isScored: true,
    picks,
    isLast: parlayIsLast(year, week),
  });

  it('knows the last week of each season', () => {
    expect(parlayIsLast(2026, 19)).toBe(false);
    expect(parlayIsLast(2026, 22)).toBe(true);
    expect(parlayIsLast(2027, 16)).toBe(false);
    expect(parlayIsLast(2027, 17)).toBe(true);
  });

  it('flags an open week with no parlays, linking to its entry', () => {
    const { rows } = buildMemberWeek({ ...nothing, parlay: openWeek(0) });
    expect(rows).toMatchObject([
      {
        section: 'Games',
        label: 'Parlay Challenge',
        enterHref: '/games/parlay-challenge/entries/week-5',
        href: '/games/parlay-challenge',
      },
    ]);
  });

  it('counts one parlay in as entered', () => {
    const [row] = buildMemberWeek({ ...nothing, parlay: openWeek(1) }).rows;
    expect([row.enterHref, row.entry]).toEqual([null, 'Entered']);
  });

  it('waits on the next playoff round, and on nothing after the last week', () => {
    const entry = (parlay: MemberWeekFacts['parlay']) =>
      buildMemberWeek({ ...nothing, parlay }).rows[0]?.entry;
    expect(entry(scoredWeek(2026, 19, 3))).toBe('Not Open Yet');
    expect(entry(scoredWeek(2026, 22, 1))).toBeNull();
    expect(entry(scoredWeek(2027, 17, 2))).toBeNull();
  });

  it('places the member by their finish among members, not by hit rank', () => {
    const standing = parlayStanding(hits, 'me', 2026, {
      weekNumber: 19,
      played: true,
    });
    expect(standing).toEqual({
      rank: 2,
      of: 2,
      total: '+600',
      lastWeek: '+600',
      lastWeekRank: 2,
    });
    const [row] = buildMemberWeek({
      ...nothing,
      standings: { parlay: standing! },
    }).rows;
    expect([row.label, row.standing, row.season]).toEqual([
      'Parlay Challenge',
      '2nd',
      '+600',
    ]);
  });

  it('says No Hits for a scored week they played and missed', () => {
    const lastWeek = (played: boolean) =>
      parlayStanding(hits, 'me', 2026, { weekNumber: 20, played });
    expect(lastWeek(true)).toMatchObject({
      lastWeek: 'No Hits',
      lastWeekRank: null,
    });
    expect(lastWeek(false)).toMatchObject({ lastWeek: null });
  });

  it('says No Hits for a member who has never hit, with no standing yet', () => {
    const standing = parlayStanding(hits, 'bob', 2026, {
      weekNumber: 19,
      played: true,
    });
    expect(standing).toEqual({
      rank: null,
      of: null,
      total: null,
      lastWeek: 'No Hits',
      lastWeekRank: null,
    });
    const [row] = buildMemberWeek({
      ...nothing,
      standings: { parlay: standing! },
    }).rows;
    expect([row.label, row.standing, row.season, row.lastWeek]).toEqual([
      'Parlay Challenge',
      null,
      null,
      'No Hits',
    ]);
  });

  it('has no row for a member with no hit, no parlay in and no week to enter', () => {
    expect(parlayStanding(hits, 'bob', 2026, null)).toBeNull();
    const { rows } = buildMemberWeek({
      ...nothing,
      parlay: { ...openWeek(0), isOpen: false },
    });
    expect(rows).toEqual([]);
  });
});

describe('placeAndScore', () => {
  it('joins a place and score, or gives whichever there is', () => {
    expect(placeAndScore('9th', '50.40')).toBe('9th (50.40)');
    expect(placeAndScore(null, 'No Picks')).toBe('No Picks');
    expect(placeAndScore('9th', null)).toBe('9th');
    expect(placeAndScore(null, null)).toBeNull();
  });
});

describe('pointsLeague', () => {
  const scores = [
    { entrant: 'me', week: 1, points: 100 },
    { entrant: 'you', week: 1, points: 120 },
    { entrant: 'them', week: 1, points: 90 },
    { entrant: 'me', week: 2, points: 130 },
    { entrant: 'you', week: 2, points: 80 },
    { entrant: 'them', week: 2, points: 95 },
    // Week 3 is still being played.
    { entrant: 'me', week: 3, points: 10 },
    { entrant: 'you', week: 3, points: 60 },
  ];

  it('places the season on every score, and last week on finished ones', () => {
    expect(pointsLeague(scores, 'me', 3)).toEqual({
      season: { rank: 2, of: 3, points: 240 },
      lastWeek: { rank: 1, of: 3, week: 2, points: 130 },
    });
  });

  it('adds up an entrant’s teams in the same week, as D12 has twelve', () => {
    expect(
      pointsLeague(
        [
          { entrant: 'me', week: 1, points: 50 },
          { entrant: 'me', week: 1, points: 60 },
          { entrant: 'you', week: 1, points: 100 },
        ],
        'me',
        2,
      ).lastWeek,
    ).toEqual({ rank: 1, of: 2, week: 1, points: 110 });
  });

  it('has no last week before one is finished', () => {
    expect(pointsLeague(scores.slice(0, 3), 'me', 1)).toEqual({
      season: { rank: 2, of: 3, points: 100 },
      lastWeek: null,
    });
  });

  it('has no place for an entrant with no scores yet', () => {
    expect(pointsLeague([], 'me', 1)).toEqual({ season: null, lastWeek: null });
  });
});

describe('cupFacts', () => {
  const side = (name: string, userId: string | null = name): CupGameSide => ({
    cupTeamId: `cup-${name}`,
    teamId: `team-${name}`,
    userId,
    name,
  });
  const game = (
    round: string,
    top: CupGameSide | null,
    bottom: CupGameSide | null,
    winner: CupGameSide | null = null,
  ): CupGameRow => ({
    round,
    top,
    bottom,
    winningTeamId: winner?.cupTeamId ?? null,
  });
  const me = side('me');
  const you = side('you');
  const them = side('them');
  const score = (who: CupGameSide, mapping: string, pointsScored: number) => ({
    teamId: who.teamId,
    mapping,
    pointsScored,
  });

  it('is null before the bracket has a game for them', () => {
    expect(cupFacts([game('ROUND_OF_64', you, them)], [], 'me')).toBeNull();
  });

  it('gives their newest result and their game now', () => {
    expect(
      cupFacts(
        [game('ROUND_OF_64', me, you, me), game('ROUND_OF_32', me, them)],
        [score(me, 'ROUND_OF_64', 120.5), score(you, 'ROUND_OF_64', 99.25)],
        'me',
      ),
    ).toEqual({
      lastGame: {
        round: 'ROUND_OF_64',
        won: true,
        points: 120.5,
        opponentPoints: 99.25,
        opponent: 'you',
      },
      current: { round: 'ROUND_OF_32', opponent: 'them' },
      latestRound: 'ROUND_OF_64',
    });
  });

  it('reads a game with no opponent as a bye', () => {
    expect(
      cupFacts([game('ROUND_OF_64', me, null, me)], [], 'me')?.lastGame,
    ).toMatchObject({ won: true, opponent: null });
  });
});

describe('dashboard rows for the cup, D12 and Autodraft BBM', () => {
  const cupRow = (cup: MemberWeekFacts['cup']) =>
    buildMemberWeek({ ...nothing, cup }).rows[0];
  const won = {
    round: 'ROUND_OF_32' as const,
    won: true,
    points: 120.5,
    opponentPoints: 99.25,
    opponent: 'Herbal',
  };

  it('says how the last round went and who is next', () => {
    expect(
      cupRow({
        lastGame: won,
        current: { round: 'ROUND_OF_16', opponent: 'Jom' },
        latestRound: 'ROUND_OF_32',
      }),
    ).toMatchObject({
      section: 'Leagues',
      label: 'Cup',
      lastWeek: 'Round of 32: won 120.50 to 99.25 against Herbal',
      thisWeek: 'Round of 16 against Jom',
      href: '/leagues/cup',
    });
  });

  it('keeps an old loss out of last week, and says where they went out', () => {
    expect(
      cupRow({
        lastGame: { ...won, round: 'ROUND_OF_64', won: false },
        current: null,
        latestRound: 'ROUND_OF_16',
      }),
    ).toMatchObject({ lastWeek: null, thisWeek: 'Out in the round of 64' });
  });

  it('names the champion and the runner-up', () => {
    const final = { ...won, round: 'ROUND_OF_2' as const };
    const facts = { current: null, latestRound: 'ROUND_OF_2' as const };
    expect(cupRow({ ...facts, lastGame: final }).thisWeek).toBe('Champion');
    expect(
      cupRow({ ...facts, lastGame: { ...final, won: false } }).thisWeek,
    ).toBe('Runner-up');
  });

  it('gives D12 and Autodraft BBM their week and season, in nav order', () => {
    const league = {
      season: { rank: 3, of: 12, points: 1040.5 },
      lastWeek: { rank: 2, of: 12, week: 7, points: 142.3 },
    };
    const { rows } = buildMemberWeek({
      ...nothing,
      bestBall: league,
      d12: league,
    });
    expect(rows.map(row => row.label)).toEqual(['D12', 'Autodraft BBM']);
    expect(rows[0]).toMatchObject({
      section: 'Side Leagues',
      lastWeekPlace: '2nd',
      lastWeek: '142.30',
      standing: '3rd',
      season: '1040.50',
      href: '/side-leagues/d12',
    });
  });
});
