import {
  type FieldParlay,
  type GradedResult,
  type MemberParlay,
  type ParlayLegRow,
  averageLegOdds,
  buildMostBacked,
  buildParlayBetTypes,
  buildParlayCareer,
  buildParlaySeasons,
  cleanSweeps,
  countParlayTitlesIn,
  isNearMiss,
  longestHit,
} from './parlayProfile';
import { describe, expect, it } from 'vitest';

const leg = (
  result: ParlayLegRow['result'],
  over: Partial<ParlayLegRow> = {},
): ParlayLegRow => ({
  result,
  priceAmerican: 150,
  market: 'h2h',
  selection: 'Detroit Lions',
  playerId: null,
  playerName: null,
  ...over,
});

let ids = 0;

/** One of "me"'s parlays: 2027 week 3 unless told otherwise. */
const mine = (
  result: GradedResult,
  decimalOdds: number,
  legs: ParlayLegRow[],
  { year = 2027, weekNumber = 3 } = {},
): MemberParlay => ({
  id: `m${ids++}`,
  year,
  weekNumber,
  parlayWeekId: `${year}-${weekNumber}`,
  result,
  decimalOdds,
  legs,
});

/** The field's copy of a parlay, or a rival's. */
const asField = (parlay: MemberParlay, userId = 'me'): FieldParlay => ({
  id: parlay.id,
  userId,
  year: parlay.year,
  weekNumber: parlay.weekNumber,
  result: parlay.result,
  decimalOdds: parlay.decimalOdds,
  legs: parlay.legs.length,
});

const rival = (
  userId: string,
  result: GradedResult,
  decimalOdds: number,
  { year = 2027, weekNumber = 3, legs = 3 } = {},
): FieldParlay => ({
  id: `f${ids++}`,
  userId,
  year,
  weekNumber,
  result,
  decimalOdds,
  legs,
});

const won3 = [leg('WON'), leg('WON'), leg('WON')];

describe('longestHit', () => {
  it('is nothing without a hit', () => {
    expect(longestHit([mine('LOST', 8, [leg('LOST')])])).toBeNull();
  });

  // A void parlay is stored at decimal odds of 1, which has no American price.
  it('does not throw on a void parlay', () => {
    expect(() =>
      longestHit([mine('VOID', 1, [leg('PUSH')]), mine('WON', 11, won3)]),
    ).not.toThrow();
    expect(longestHit([mine('VOID', 1, [leg('VOID')])])).toBeNull();
  });

  it('takes the longest odds', () => {
    expect(
      longestHit([mine('WON', 3, won3), mine('WON', 43.5, won3)]),
    ).toMatchObject({ americanOdds: 4250, legs: 3 });
  });
});

describe('cleanSweeps', () => {
  it('needs all three parlays to hit in the same week', () => {
    const week = (weekNumber: number, results: GradedResult[]) =>
      results.map(result => mine(result, 4, won3, { weekNumber }));

    expect(cleanSweeps(week(3, ['WON', 'WON', 'WON']))).toBe(1);
    expect(cleanSweeps(week(3, ['WON', 'WON', 'LOST']))).toBe(0);
    // Three hits, but spread over two weeks.
    expect(cleanSweeps([...week(3, ['WON', 'WON']), ...week(4, ['WON'])])).toBe(
      0,
    );
  });
});

describe('isNearMiss', () => {
  it('is a miss with one lost leg, not two', () => {
    expect(
      isNearMiss(mine('LOST', 8, [leg('WON'), leg('WON'), leg('LOST')])),
    ).toBe(true);
    expect(
      isNearMiss(mine('LOST', 8, [leg('WON'), leg('LOST'), leg('LOST')])),
    ).toBe(false);
    expect(isNearMiss(mine('WON', 8, won3))).toBe(false);
  });
});

describe('buildParlaySeasons', () => {
  it('counts hits, misses, average odds and the leg record', () => {
    const parlays = [
      mine('WON', 11, [leg('WON'), leg('WON'), leg('PUSH')]),
      mine('LOST', 8, [leg('WON'), leg('LOST'), leg('VOID')]),
      mine('VOID', 1, [leg('VOID'), leg('PUSH')]),
    ];
    const [season] = buildParlaySeasons({
      mine: parlays,
      field: parlays.map(parlay => asField(parlay)),
      userId: 'me',
      overYears: new Set(),
    });

    expect(season).toMatchObject({
      year: 2027,
      parlays: 3,
      hits: 1,
      misses: 1,
      voidedParlays: 1,
      // Voids are left out of the hit rate and the average odds.
      hitRate: 0.5,
      // The mean of 11 and 8 in decimal odds.
      averageOdds: 850,
      averageLegOdds: 150,
      // Pushes and voids are left out of the leg record.
      legsWon: 3,
      legsLost: 1,
      legWinRate: 0.75,
      inProgress: true,
    });
  });

  it('has no hit rate, odds or places when every parlay was void', () => {
    const parlays = [mine('VOID', 1, [leg('VOID')])];
    const [season] = buildParlaySeasons({
      mine: parlays,
      field: parlays.map(parlay => asField(parlay)),
      userId: 'me',
      overYears: new Set(),
    });

    expect(season.hitRate).toBeNull();
    expect(season.averageOdds).toBeNull();
    expect(season.finish).toBeNull();
    expect(season.hitRank).toBeNull();
  });

  it('places the member among members, and their best hit among hits', () => {
    const best = mine('WON', 11, won3);
    const parlays = [best, mine('WON', 3, won3)];
    const field = [
      ...parlays.map(parlay => asField(parlay)),
      rival('ann', 'WON', 21),
      rival('bob', 'WON', 2),
      rival('bob', 'LOST', 50),
    ];
    const [season] = buildParlaySeasons({
      mine: parlays,
      field,
      userId: 'me',
      overYears: new Set([2027]),
    });

    // ann's hit, then two of mine, then bob's: bob's miss is not on the board.
    expect(season.finish).toEqual({ rank: 2, fieldSize: 3, tied: false });
    expect(season.hitRank).toEqual({ rank: 2, fieldSize: 4, tied: false });
    expect(season.inProgress).toBe(false);
  });

  it('finishes 2nd behind a member who holds the top three hits', () => {
    const fourth = mine('WON', 5, won3);
    const [season] = buildParlaySeasons({
      mine: [fourth],
      field: [
        rival('ann', 'WON', 40),
        rival('ann', 'WON', 30),
        rival('ann', 'WON', 20),
        asField(fourth),
      ],
      userId: 'me',
      overYears: new Set([2027]),
    });

    expect(season.finish).toEqual({ rank: 2, fieldSize: 2, tied: false });
    expect(season.hitRank).toEqual({ rank: 4, fieldSize: 4, tied: false });
  });

  it('places the next member after every member tied above them', () => {
    const mineHit = mine('WON', 5, won3);
    const [season] = buildParlaySeasons({
      mine: [mineHit],
      field: [
        rival('ann', 'WON', 40),
        rival('bob', 'WON', 40),
        asField(mineHit),
      ],
      userId: 'me',
      overYears: new Set([2027]),
    });

    expect(season.finish).toEqual({ rank: 3, fieldSize: 3, tied: false });
  });

  it('ranks each season apart, newest first', () => {
    const playoffs = mine('WON', 3, won3, { year: 2026, weekNumber: 19 });
    const regular = mine('WON', 3, won3, { year: 2027 });
    const seasons = buildParlaySeasons({
      mine: [playoffs, regular],
      field: [
        asField(playoffs),
        asField(regular),
        // Longer, but in 2027: it does not touch the 2026 finish.
        rival('ann', 'WON', 50, { year: 2027 }),
      ],
      userId: 'me',
      overYears: new Set([2026]),
    });

    expect(seasons.map(season => [season.year, season.finish])).toEqual([
      [2027, { rank: 2, fieldSize: 2, tied: false }],
      [2026, { rank: 1, fieldSize: 1, tied: false }],
    ]);
  });

  it('shares a rank between hits level on every tiebreaker', () => {
    const parlays = [mine('WON', 11, won3)];
    const [season] = buildParlaySeasons({
      mine: parlays,
      field: [
        ...parlays.map(parlay => asField(parlay)),
        rival('ann', 'WON', 11),
      ],
      userId: 'me',
      overYears: new Set([2027]),
    });

    expect(season.finish).toEqual({ rank: 1, fieldSize: 2, tied: true });
  });

  it('breaks a tie by legs, then by hits that season', () => {
    const parlays = [mine('WON', 11, won3)];
    const byLegs = buildParlaySeasons({
      mine: parlays,
      field: [
        ...parlays.map(parlay => asField(parlay)),
        rival('ann', 'WON', 11, { legs: 4 }),
      ],
      userId: 'me',
      overYears: new Set([2027]),
    });
    expect(byLegs[0].finish).toMatchObject({ rank: 2, tied: false });

    const byHits = buildParlaySeasons({
      mine: parlays,
      field: [
        ...parlays.map(parlay => asField(parlay)),
        rival('ann', 'WON', 11),
        rival('ann', 'WON', 2, { weekNumber: 4 }),
      ],
      userId: 'me',
      overYears: new Set([2027]),
    });
    expect(byHits[0].finish).toMatchObject({ rank: 2, tied: false });
  });
});

describe('countParlayTitlesIn', () => {
  const titles = (field: FieldParlay[], userId = 'me', overYears = [2027]) =>
    countParlayTitlesIn(field, userId, new Set(overYears));

  it('gives none for a season that is not over', () => {
    expect(titles([rival('me', 'WON', 11)], 'me', [])).toBe(0);
  });

  it('crowns both members when their hits stay level', () => {
    const field = [rival('me', 'WON', 11), rival('ann', 'WON', 11)];
    expect(titles(field, 'me')).toBe(1);
    expect(titles(field, 'ann')).toBe(1);
  });

  it('gives one star per season, 2026 and 2027 alike', () => {
    const field = [
      rival('me', 'WON', 11, { year: 2026, weekNumber: 20 }),
      rival('me', 'WON', 11),
    ];
    expect(titles(field, 'me', [2026, 2027])).toBe(2);
  });

  it('counts two tied hits at 1st by one member as one title', () => {
    const field = [
      rival('me', 'WON', 11),
      rival('me', 'WON', 11, { weekNumber: 4 }),
    ];
    expect(titles(field)).toBe(1);
  });

  it('ranks each season apart', () => {
    const field = [
      rival('me', 'WON', 11, { year: 2026, weekNumber: 22, legs: 1 }),
      rival('ann', 'WON', 5, { year: 2026, weekNumber: 21 }),
      rival('me', 'WON', 3),
      rival('ann', 'WON', 11),
      rival('ann', 'WON', 500, { year: 2028 }),
      rival('me', 'LOST', 900, { year: 2028 }),
    ];
    expect(titles(field, 'me', [2026, 2027, 2028])).toBe(1);
    expect(titles(field, 'ann', [2026, 2027, 2028])).toBe(2);
  });
});

describe('buildParlayCareer', () => {
  it('counts places from the finish among members, not the hit rank', () => {
    const fourth = mine('WON', 5, won3);
    const field = [
      rival('ann', 'WON', 40),
      rival('ann', 'WON', 30),
      rival('ann', 'WON', 20),
      asField(fourth),
    ];
    const seasons = buildParlaySeasons({
      mine: [fourth],
      field,
      userId: 'me',
      overYears: new Set([2027]),
    });
    const career = buildParlayCareer({ mine: [fourth], field, seasons });

    expect(career).toMatchObject({
      titles: 0,
      topThrees: 1,
      bestFinish: { rank: 2, year: 2027 },
    });
    expect(countParlayTitlesIn(field, 'me', new Set([2027]))).toBe(0);
    expect(countParlayTitlesIn(field, 'ann', new Set([2027]))).toBe(1);
  });

  it('measures hit rate and odds against the whole field, the member included', () => {
    const parlays = [
      mine('WON', 11, won3),
      mine('LOST', 8, [leg('WON'), leg('LOST')]),
    ];
    const field = [
      ...parlays.map(parlay => asField(parlay)),
      rival('ann', 'LOST', 5),
      rival('ann', 'LOST', 5),
      rival('ann', 'VOID', 1),
    ];
    const seasons = buildParlaySeasons({
      mine: parlays,
      field,
      userId: 'me',
      overYears: new Set([2027]),
    });
    const career = buildParlayCareer({ mine: parlays, field, seasons });

    expect(career).toMatchObject({
      hits: 1,
      hitRate: 0.5,
      // One hit in four parlays with odds; ann's void is neither.
      fieldHitRate: 0.25,
      averageOdds: 850,
      // 11, 8, 5 and 5.
      fieldAverageOdds: 625,
      averageLegs: 2.5,
      nearMisses: 1,
      titles: 1,
      topThrees: 1,
      bestFinish: { rank: 1, year: 2027 },
      current: null,
      longestHit: { americanOdds: 1000 },
    });
  });

  it('shows where they stand in a season still being played', () => {
    const parlays = [mine('WON', 11, won3)];
    const field = parlays.map(parlay => asField(parlay));
    const seasons = buildParlaySeasons({
      mine: parlays,
      field,
      userId: 'me',
      overYears: new Set(),
    });
    const career = buildParlayCareer({ mine: parlays, field, seasons });

    expect(career.titles).toBe(0);
    expect(career.bestFinish).toBeNull();
    expect(career.current).toMatchObject({ rank: 1, year: 2027 });
  });
});

describe('buildParlayBetTypes', () => {
  it('splits legs by kind of bet, most first, skipping unknown markets', () => {
    const rows = buildParlayBetTypes([
      mine('LOST', 8, [
        leg('WON', { market: 'player_pass_yds', playerName: 'Jared Goff' }),
        leg('LOST', { market: 'player_pass_tds', playerName: 'Jared Goff' }),
        leg('PUSH', { market: 'player_pass_yds', playerName: 'Jared Goff' }),
        leg('WON'),
        leg('WON', { market: 'not_a_market' }),
      ]),
    ]);

    expect(rows).toEqual([
      {
        category: 'passing',
        label: 'Passing',
        legs: 3,
        won: 1,
        lost: 1,
        winRate: 0.5,
      },
      {
        category: 'game',
        label: 'Game Lines',
        legs: 1,
        won: 1,
        lost: 0,
        winRate: 1,
      },
    ]);
  });
});

describe('buildMostBacked', () => {
  it('counts players and teams, leaving out totals', () => {
    const rows = buildMostBacked([
      mine('LOST', 8, [
        leg('WON', {
          market: 'player_pass_yds',
          playerId: 'goff',
          playerName: 'Jared Goff',
        }),
        leg('LOST', {
          market: 'player_pass_tds',
          playerId: 'goff',
          playerName: 'Jared Goff',
        }),
        leg('WON', { market: 'spreads' }),
        leg('WON', { market: 'totals', selection: 'Over' }),
      ]),
    ]);

    expect(rows).toEqual([
      { key: 'player:goff', name: 'Jared Goff', legs: 2, won: 1, lost: 1 },
      {
        key: 'team:Detroit Lions',
        name: 'Detroit Lions',
        legs: 1,
        won: 1,
        lost: 0,
      },
    ]);
  });
});

describe('averageLegOdds', () => {
  it('averages leg prices in decimal odds', () => {
    // -200 is 1.5 and +300 is 4, so the mean is 2.75: +175.
    expect(
      averageLegOdds([
        leg('WON', { priceAmerican: -200 }),
        leg('LOST', { priceAmerican: 300 }),
      ]),
    ).toBe(175);
    expect(averageLegOdds([])).toBeNull();
  });
});
