import {
  CATEGORY_LABEL,
  type MarketCategory,
  MARKETS,
  isMarketKey,
} from '~/libs/parlay/markets';
import {
  type ParlayLegResult,
  type ParlayResult,
  americanToDecimal,
  decimalToAmerican,
} from '~/libs/parlay/odds';
import {
  type Place,
  hitLeaderboard,
  memberPlaces,
} from '~/libs/parlay/standings';

/**
 * The Parlay tab, worked out from rows already read: no Prisma here.
 *
 * Only graded parlays come in, from weeks the season has (`parlayWeekRuns`):
 * a grade is written once every game of the week is complete, so nothing here
 * can give away an open week's parlays.
 *
 * Every season is one result, whichever board it was played on: 2026 was
 * the playoffs and 2027 on is the regular season, and both read "2026",
 * "2027".
 *
 * The standings rank hits, not members, so a season gives two places, a
 * finish and a hit rank (`memberPlaces`). The finish decides the champion.
 */

export type GradedResult = Exclude<ParlayResult, 'PENDING'>;

export type ParlayLegRow = {
  result: ParlayLegResult;
  /** The leg's price when the parlay was saved. */
  priceAmerican: number;
  market: string;
  selection: string;
  playerId: string | null;
  playerName: string | null;
};

/** One of the member's own parlays, with its legs. */
export type MemberParlay = {
  id: string;
  year: number;
  weekNumber: number;
  parlayWeekId: string;
  result: GradedResult;
  decimalOdds: number;
  legs: ParlayLegRow[];
};

/** Any member's parlay in the same seasons, with its legs only counted. */
export type FieldParlay = {
  id: string;
  userId: string;
  year: number;
  weekNumber: number;
  result: GradedResult;
  decimalOdds: number;
  legs: number;
};

export type ParlayHit = {
  americanOdds: number;
  legs: number;
  year: number;
  weekNumber: number;
};

export type ParlayTotals = {
  parlays: number;
  hits: number;
  misses: number;
  /** Every leg pushed or was voided, so it neither hit nor missed. */
  voidedParlays: number;
  /** Hits out of hits and misses; voids are neither. */
  hitRate: number | null;
  /**
   * The mean odds of the parlays they built, in American odds. A void parlay
   * has no odds, so it is left out; null with none left.
   */
  averageOdds: number | null;
  /** The mean price of the legs they picked, in American odds. */
  averageLegOdds: number | null;
  legsWon: number;
  legsLost: number;
  /** Won out of won and lost; pushes and voids are neither. */
  legWinRate: number | null;
  longestHit: ParlayHit | null;
};

export type ParlaySeason = ParlayTotals & {
  year: number;
  /** Not settled yet, so its leader is not its champion yet. */
  inProgress: boolean;
  /** Among the members who hit that season; null without a hit. */
  finish: Place | null;
  /** Their best hit's place among every hit that season. */
  hitRank: Place | null;
};

export type ParlayCareer = ParlayTotals & {
  /** Everyone's hit rate over the seasons the member played, them included. */
  fieldHitRate: number | null;
  /** Everyone's average odds over the same seasons. */
  fieldAverageOdds: number | null;
  averageLegs: number | null;
  nearMisses: number;
  cleanSweeps: number;
  titles: number;
  topThrees: number;
  topFives: number;
  bestFinish: (Place & { year: number }) | null;
  /** Where they stand in the season still being played. */
  current: (Place & { year: number }) | null;
};

export type ParlayBetType = {
  category: MarketCategory;
  label: string;
  legs: number;
  won: number;
  lost: number;
  /** Won out of won and lost, or null with neither. */
  winRate: number | null;
};

export type ParlayBacked = {
  key: string;
  name: string;
  legs: number;
  won: number;
  lost: number;
};

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);

const average = (values: number[]) =>
  values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;

/**
 * Rows for `hitLeaderboard`, which ranks hits as the standings do. The
 * member's own parlays carry no `userId`, and need none to be ranked among
 * themselves.
 */
const hitInputs = (hits: (FieldParlay | MemberParlay)[]) =>
  hits.map(hit => ({
    parlayId: hit.id,
    userId: 'userId' in hit ? hit.userId : '',
    weekNumber: hit.weekNumber,
    legs: typeof hit.legs === 'number' ? hit.legs : hit.legs.length,
    decimalOdds: hit.decimalOdds,
  }));

/**
 * The longest hit, ranked as the standings rank hits. Only hits are converted:
 * a void parlay is stored at decimal odds of 1, which has no American price.
 */
export function longestHit(parlays: MemberParlay[]): ParlayHit | null {
  const hits = parlays.filter(parlay => parlay.result === 'WON');
  const [best] = hitLeaderboard(hitInputs(hits));
  if (!best) return null;
  return {
    americanOdds: best.americanOdds,
    legs: best.legs,
    year: hits.find(hit => hit.id === best.parlayId)!.year,
    weekNumber: best.weekNumber,
  };
}

/**
 * Weeks in which all three of the member's parlays hit. The Super Bowl allows
 * one parlay, so it can never be one.
 */
export function cleanSweeps(parlays: MemberParlay[]): number {
  const hitsByWeek = new Map<string, number>();
  for (const parlay of parlays) {
    if (parlay.result !== 'WON') continue;
    hitsByWeek.set(
      parlay.parlayWeekId,
      (hitsByWeek.get(parlay.parlayWeekId) ?? 0) + 1,
    );
  }
  return [...hitsByWeek.values()].filter(hits => hits >= 3).length;
}

/** A missed parlay that one lost leg cost. */
export const isNearMiss = (parlay: MemberParlay) =>
  parlay.result === 'LOST' &&
  parlay.legs.filter(leg => leg.result === 'LOST').length === 1 &&
  !parlay.legs.some(leg => leg.result === 'PENDING');

/**
 * The mean of the parlays' decimal odds, as American odds. Averaging in
 * decimal odds keeps a favourite's -150 and a long shot's +900 on one scale.
 */
export function averageOdds(
  parlays: { result: GradedResult; decimalOdds: number }[],
): number | null {
  const mean = average(
    parlays
      .filter(parlay => parlay.result !== 'VOID')
      .map(parlay => parlay.decimalOdds),
  );
  return mean === null ? null : decimalToAmerican(mean);
}

/** The mean of the legs' prices, averaged in decimal odds as above. */
export function averageLegOdds(legs: ParlayLegRow[]): number | null {
  const mean = average(legs.map(leg => americanToDecimal(leg.priceAmerican)));
  return mean === null ? null : decimalToAmerican(mean);
}

function totals(parlays: MemberParlay[]): ParlayTotals {
  const count = (result: GradedResult) =>
    parlays.filter(parlay => parlay.result === result).length;
  const legs = parlays.flatMap(parlay => parlay.legs);
  const hits = count('WON');
  const misses = count('LOST');
  const legsWon = legs.filter(leg => leg.result === 'WON').length;
  const legsLost = legs.filter(leg => leg.result === 'LOST').length;

  return {
    parlays: parlays.length,
    hits,
    misses,
    voidedParlays: count('VOID'),
    hitRate: rate(hits, hits + misses),
    averageOdds: averageOdds(parlays),
    averageLegOdds: averageLegOdds(legs),
    legsWon,
    legsLost,
    legWinRate: rate(legsWon, legsWon + legsLost),
    longestHit: longestHit(parlays),
  };
}

/** Every member's places in each season, ranked once per season. */
export function placesByYear(field: FieldParlay[]) {
  const hits = field.filter(parlay => parlay.result === 'WON');
  const years = [...new Set(hits.map(hit => hit.year))];
  return new Map(
    years.map(year => [
      year,
      memberPlaces(
        hitLeaderboard(hitInputs(hits.filter(hit => hit.year === year))),
      ),
    ]),
  );
}

/** One row per season the member has a graded parlay in, newest first. */
export function buildParlaySeasons({
  mine,
  field,
  userId,
  overYears,
}: {
  mine: MemberParlay[];
  field: FieldParlay[];
  userId: string;
  /** Seasons that are settled; see `parlaySeasonOver`. */
  overYears: Set<number>;
}): ParlaySeason[] {
  const years = [...new Set(mine.map(parlay => parlay.year))].sort(
    (a, b) => b - a,
  );
  const places = placesByYear(field);

  return years.map(year => {
    const standing = places.get(year)?.get(userId);
    return {
      year,
      inProgress: !overYears.has(year),
      finish: standing?.finish ?? null,
      hitRank: standing?.hitRank ?? null,
      ...totals(mine.filter(parlay => parlay.year === year)),
    };
  });
}

/**
 * Seasons won: a finish of 1st in a settled season, from the hits alone. The
 * badge is worked out on every profile tab, so it loads nobody's legs.
 */
export function countParlayTitlesIn(
  hits: FieldParlay[],
  userId: string,
  overYears: Set<number>,
): number {
  return [...placesByYear(hits)].filter(
    ([year, places]) =>
      overYears.has(year) && places.get(userId)?.finish.rank === 1,
  ).length;
}

export function buildParlayCareer({
  mine,
  field,
  seasons,
}: {
  mine: MemberParlay[];
  field: FieldParlay[];
  seasons: ParlaySeason[];
}): ParlayCareer {
  const finished = [...seasons]
    .sort((a, b) => a.year - b.year)
    .flatMap(season =>
      !season.inProgress && season.finish
        ? [{ ...season.finish, year: season.year }]
        : [],
    );
  let bestFinish: ParlayCareer['bestFinish'] = null;
  for (const finish of finished) {
    // The latest wins a tie, so a repeat champion sees their newest title.
    if (!bestFinish || finish.rank <= bestFinish.rank) bestFinish = finish;
  }
  const running = seasons.find(season => season.inProgress);

  return {
    ...totals(mine),
    fieldHitRate: rate(
      field.filter(parlay => parlay.result === 'WON').length,
      field.filter(parlay => parlay.result !== 'VOID').length,
    ),
    fieldAverageOdds: averageOdds(field),
    averageLegs: average(mine.map(parlay => parlay.legs.length)),
    nearMisses: mine.filter(isNearMiss).length,
    cleanSweeps: cleanSweeps(mine),
    // Two tied hits at 1st by one member are still one title.
    titles: finished.filter(finish => finish.rank === 1).length,
    topThrees: finished.filter(finish => finish.rank <= 3).length,
    topFives: finished.filter(finish => finish.rank <= 5).length,
    bestFinish,
    current:
      running?.finish != null
        ? { ...running.finish, year: running.year }
        : null,
  };
}

/** Legs won and lost by kind of bet, most legs first. */
export function buildParlayBetTypes(mine: MemberParlay[]): ParlayBetType[] {
  const byCategory = new Map<MarketCategory, ParlayBetType>();
  for (const leg of mine.flatMap(parlay => parlay.legs)) {
    if (!isMarketKey(leg.market)) continue;
    const category = MARKETS[leg.market].category;
    const row = byCategory.get(category) ?? {
      category,
      label: CATEGORY_LABEL[category],
      legs: 0,
      won: 0,
      lost: 0,
      winRate: null,
    };
    row.legs++;
    if (leg.result === 'WON') row.won++;
    if (leg.result === 'LOST') row.lost++;
    byCategory.set(category, row);
  }
  return [...byCategory.values()]
    .map(row => ({ ...row, winRate: rate(row.won, row.won + row.lost) }))
    .sort((a, b) => b.legs - a.legs || a.label.localeCompare(b.label));
}

/**
 * The players and teams they bet on most: a prop by its player, a moneyline
 * or spread by its team. A total is on neither, so it is left out.
 */
export function buildMostBacked(mine: MemberParlay[]): ParlayBacked[] {
  const backed = new Map<string, ParlayBacked>();
  for (const leg of mine.flatMap(parlay => parlay.legs)) {
    if (leg.market === 'totals') continue;
    const name = leg.playerName ?? leg.selection;
    const key = leg.playerName
      ? `player:${leg.playerId ?? leg.playerName}`
      : `team:${leg.selection}`;
    const row = backed.get(key) ?? { key, name, legs: 0, won: 0, lost: 0 };
    row.legs++;
    if (leg.result === 'WON') row.won++;
    if (leg.result === 'LOST') row.lost++;
    backed.set(key, row);
  }
  return [...backed.values()].sort(
    (a, b) => b.legs - a.legs || a.name.localeCompare(b.name),
  );
}
