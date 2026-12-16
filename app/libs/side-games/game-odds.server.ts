import { z } from 'zod';
import {
  GAME_MARKETS,
  type OddsApiEventOdds,
  oddsApiEventOdds,
} from '~/libs/parlay/markets';
import {
  getNflWeekGameOdds,
  saveNflWeekGameOdds,
} from '~/models/nflweekgameodds.server';

const BASE_URL = 'https://api.the-odds-api.com/v4/sports/americanfootball_nfl';
export const BOOKMAKER = 'draftkings';

/** A stored fetch younger than this stands in for a new one. */
const FRESH_FOR_MS = 6 * 60 * 60 * 1000;

/** What the API reported spending, from its response headers. */
export type OddsApiUsage = {
  /** Credits this fetch spent. */
  spent: number;
  /** Credits left on the plan afterwards, when the API said. */
  remaining: number | null;
};

/** What the week's game lines need to know about a game. */
export type GameOddsGame = {
  gameStartTime: Date;
  homeTeam: { name: string };
};

/** The API wants whole seconds: 2027-01-09T18:00:00Z. */
export const apiTime = (date: Date) => date.toISOString().slice(0, -5) + 'Z';

/**
 * The week's DraftKings moneylines, spreads and totals, shared by the Spread
 * Pool and the Parlay Challenge. One call returns all three for every game,
 * so whichever game asks first pays the three credits and the other reads the
 * stored copy for nothing.
 *
 * The stored copy is used while it is under six hours old and has a spread on
 * every game still to kick off. Otherwise, or with `refresh`, the call is
 * made again and replaces it. Throws when the key is missing or the call
 * fails, with the API's own message.
 */
export async function getWeekGameOdds(
  year: number,
  week: number,
  games: GameOddsGame[],
  { now = new Date(), refresh = false } = {},
): Promise<{ events: OddsApiEventOdds[]; usage: OddsApiUsage }> {
  const apiKey = process.env.SPREADS_API_KEY;
  if (!apiKey) throw new Error('SPREADS_API_KEY is missing.');

  if (!refresh) {
    const stored = await getNflWeekGameOdds(year, week);
    if (stored && now.getTime() - stored.fetchedAt.getTime() < FRESH_FOR_MS) {
      const events = z.array(oddsApiEventOdds).parse(stored.events);
      const spreads = new Set(
        events.filter(event => spreadsOf(event)).map(event => event.home_team),
      );
      const covered = games
        .filter(game => game.gameStartTime > now)
        .every(game => spreads.has(game.homeTeam.name));
      if (covered) return { events, usage: { spent: 0, remaining: null } };
    }
  }

  const starts = games.map(game => game.gameStartTime.getTime());
  const usage: OddsApiUsage = { spent: 0, remaining: null };
  const events = await oddsApiGet(
    '/odds',
    {
      apiKey,
      markets: GAME_MARKETS.join(','),
      bookmakers: BOOKMAKER,
      oddsFormat: 'american',
      dateFormat: 'iso',
      commenceTimeFrom: apiTime(new Date(Math.min(...starts))),
      // An hour past the last kickoff, so the window surely holds it.
      commenceTimeTo: apiTime(new Date(Math.max(...starts) + 60 * 60 * 1000)),
    },
    z.array(oddsApiEventOdds),
    usage,
  );
  await saveNflWeekGameOdds(year, week, events, now);
  return { events, usage };
}

/** DraftKings' spread market on an event, if it has one. */
export function spreadsOf(event: OddsApiEventOdds) {
  return event.bookmakers
    .find(book => book.key === BOOKMAKER)
    ?.markets.find(market => market.key === 'spreads');
}

/**
 * One Odds API request, adding what it cost to `usage`. A failed request
 * throws with the status and the API's own message.
 */
export async function oddsApiGet<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
  usage: OddsApiUsage,
): Promise<T> {
  const response = await fetch(
    `${BASE_URL}${path}?${new URLSearchParams(params).toString()}`,
  );

  const spent = Number(response.headers.get('x-requests-last'));
  if (Number.isFinite(spent)) usage.spent += spent;
  const remaining = response.headers.get('x-requests-remaining');
  if (remaining !== null && remaining !== '') {
    usage.remaining = Number(remaining);
  }

  if (!response.ok) {
    throw new Error(
      `The Odds API returned ${response.status}: ${await responseErrorDetail(
        response,
      )}`,
    );
  }
  return schema.parse(await response.json());
}

const MAX_ERROR_DETAIL = 200;

/**
 * The concrete reason an Odds API call failed, preferring the API's own
 * `message` and falling back to the raw body, truncated so an HTML error page
 * does not swamp the alert.
 */
async function responseErrorDetail(response: Response) {
  let body: string;
  try {
    body = await response.text();
  } catch {
    return 'no response body';
  }

  let detail = body.trim();
  try {
    const parsed = JSON.parse(detail) as { message?: unknown };
    if (typeof parsed.message === 'string') detail = parsed.message;
  } catch {
    // Keep the raw body.
  }

  if (!detail) return 'no response body';
  return detail.length > MAX_ERROR_DETAIL
    ? `${detail.slice(0, MAX_ERROR_DETAIL)}...`
    : detail;
}
