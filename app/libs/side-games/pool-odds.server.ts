import {
  type GameOddsGame,
  getWeekGameOdds,
  spreadsOf,
} from './game-odds.server';

/** The spreads keyed by team name, as the admin page pre-fills them. */
export type SpreadLinesByTeam = Map<string, number>;

export type SpreadLinesFailureReason =
  | { kind: 'missing-api-key' }
  | { kind: 'api-error'; message: string };

/**
 * What the automation gets back: either the lines, or a reason it can turn into
 * one alert naming what an admin should fix.
 */
export type SpreadLinesResult =
  | { ok: true; linesByTeam: SpreadLinesByTeam }
  | { ok: false; reason: SpreadLinesFailureReason };

/**
 * DraftKings spreads for the week's games. They come from the week's shared
 * game lines, so a week the Parlay Challenge has fetched costs nothing more.
 * This is the admin page's path: a missing key throws the same message the
 * page has always shown, and an API failure throws rather than being
 * swallowed.
 */
export async function fetchSpreadLines(
  year: number,
  week: number,
  nflGames: GameOddsGame[],
): Promise<SpreadLinesByTeam> {
  const { events } = await getWeekGameOdds(year, week, nflGames);

  // A team with no point has no line yet, so it is left out rather than
  // recorded as a 0-point line the pool would open on.
  const spreadMapping: SpreadLinesByTeam = new Map();
  for (const event of events) {
    for (const outcome of spreadsOf(event)?.outcomes ?? []) {
      if (typeof outcome.point === 'number') {
        spreadMapping.set(outcome.name, outcome.point);
      }
    }
  }
  return spreadMapping;
}

/**
 * The automation's path: never throws. A missing key and an API failure are
 * kept apart because the first is a configuration fix and the second is worth
 * waiting out.
 */
export async function fetchSpreadLinesResult(
  year: number,
  week: number,
  nflGames: GameOddsGame[],
): Promise<SpreadLinesResult> {
  if (!process.env.SPREADS_API_KEY) {
    return { ok: false, reason: { kind: 'missing-api-key' } };
  }

  try {
    return {
      ok: true,
      linesByTeam: await fetchSpreadLines(year, week, nflGames),
    };
  } catch (error) {
    return {
      ok: false,
      reason: {
        kind: 'api-error',
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}
