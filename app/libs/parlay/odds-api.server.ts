import {
  type GameOddsGame,
  BOOKMAKER,
  type OddsApiUsage,
  apiTime,
  getWeekGameOdds,
  oddsApiGet,
} from '../side-games/game-odds.server';
import {
  PLAYER_MARKETS,
  mergeEventOdds,
  type OddsApiEventOdds,
  oddsApiEvent,
  oddsApiEventOdds,
} from './markets';
import { z } from 'zod';

export type { OddsApiUsage } from '../side-games/game-odds.server';

type ParlayOddsResult = {
  /** Each event in the window, with its game lines and props merged. */
  events: OddsApiEventOdds[];
  /** Events whose props could not be fetched; their game lines still came. */
  propFailures: { eventId: string; message: string }[];
  /** Events DraftKings returned game lines for. */
  gameLineEventIds: string[];
  /** Events whose props were fetched, whether or not any were on offer. */
  propEventIds: string[];
  usage: OddsApiUsage;
};

/**
 * Every game line and prop DraftKings offers on the week's games still to
 * kick off. The game lines are the week's shared ones, which the Spread Pool
 * may already have paid for; `refresh` asks for them again. Props cost one
 * credit per market returned for each game.
 *
 * Throws when the key is missing or the game lines cannot be fetched, since a
 * week cannot open without them. A game whose props fail is reported in
 * `propFailures` and offered with game lines only.
 *
 * `propsFor` picks the events worth a props call, which is where the credits
 * go: a retry passes only the games it still has no props for.
 */
export async function fetchParlayOdds({
  year,
  week,
  games,
  now = new Date(),
  refresh = false,
  propsFor = () => true,
}: {
  year: number;
  week: number;
  /** The games still to kick off. */
  games: GameOddsGame[];
  now?: Date;
  refresh?: boolean;
  propsFor?: (event: { id: string; home_team: string }) => boolean;
}): Promise<ParlayOddsResult> {
  const apiKey = process.env.SPREADS_API_KEY;
  if (!apiKey) throw new Error('SPREADS_API_KEY is missing.');

  const last = Math.max(...games.map(game => game.gameStartTime.getTime()));
  const window = {
    commenceTimeFrom: apiTime(now),
    commenceTimeTo: apiTime(new Date(last + 60 * 1000)),
  };
  const prices = {
    bookmakers: BOOKMAKER,
    oddsFormat: 'american',
    dateFormat: 'iso',
  };

  const { events: gameOdds, usage } = await getWeekGameOdds(year, week, games, {
    now,
    refresh,
  });
  // Listing events is free, and finds games DraftKings has props on but no
  // game lines for yet.
  const events = await oddsApiGet(
    '/events',
    { apiKey, dateFormat: 'iso', ...window },
    z.array(oddsApiEvent),
    usage,
  );
  const gameOddsById = new Map(gameOdds.map(event => [event.id, event]));

  const propFailures: ParlayOddsResult['propFailures'] = [];
  const propEventIds: string[] = [];
  const merged: OddsApiEventOdds[] = [];
  for (const event of events) {
    if (!propsFor(event)) {
      merged.push(mergeEventOdds(event, gameOddsById.get(event.id)));
      continue;
    }
    let props: OddsApiEventOdds | null = null;
    try {
      props = await oddsApiGet(
        `/events/${event.id}/odds`,
        { apiKey, markets: PLAYER_MARKETS.join(','), ...prices },
        oddsApiEventOdds,
        usage,
      );
      propEventIds.push(event.id);
    } catch (error) {
      propFailures.push({
        eventId: event.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    merged.push(mergeEventOdds(event, gameOddsById.get(event.id), props));
  }

  return {
    events: merged,
    propFailures,
    gameLineEventIds: gameOdds.map(event => event.id),
    propEventIds,
    usage,
  };
}
