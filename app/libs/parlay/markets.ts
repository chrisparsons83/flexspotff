import { z } from 'zod';

/**
 * The bets the Parlay Challenge offers, and how The Odds API's responses
 * become lines a member can pick. Everything here is pure, so the entry page,
 * the Storybook fixtures and the fetch share it.
 */

export const GAME_MARKETS = ['h2h', 'spreads', 'totals'] as const;

/** Where a market sits on the entry page. */
export type MarketCategory =
  | 'game'
  | 'touchdowns'
  | 'passing'
  | 'rushing'
  | 'receiving'
  | 'scrimmage'
  | 'defense'
  | 'kicking';

/** What each category is called, on the entry page and the profile. */
export const CATEGORY_LABEL: Record<MarketCategory, string> = {
  game: 'Game Lines',
  touchdowns: 'Touchdowns',
  passing: 'Passing',
  rushing: 'Rushing',
  receiving: 'Receiving',
  scrimmage: 'Rush + Rec',
  defense: 'Defense',
  kicking: 'Kicking',
};

/**
 * How a market's outcomes come back:
 * - `sides`: two sides of one line (a spread, an over and under)
 * - `ladder`: overs only, at many points (alternate yards, 2+ touchdowns)
 * - `yes`: a single price to back (anytime scorer)
 */
type MarketShape = 'sides' | 'ladder' | 'yes';

type MarketDefinition = {
  label: string;
  category: MarketCategory;
  shape: MarketShape;
  /**
   * The stat the market settles on. Markets on the same stat for the same
   * player share it, so a parlay holds one of them: 80.5 receiving yards and
   * the 100+ alternate are one bet at two prices.
   */
  stat: string;
};

/**
 * Lines left off the board, because no stats can settle them for certain:
 * - "No Touchdown" in the first scorer market is not a player.
 * - A D/ST to score first: Sleeper's `first_td` is a player's, and a team
 *   defence's row may not carry it, so a D/ST that scored first could be
 *   graded as a loss. Its anytime touchdown stays, since `def_td` and
 *   `def_st_td` settle that.
 * Checked when lines are fetched, and again when they are shown and saved,
 * for a board stored before.
 */
export const leftOffBoard = (line: {
  market: string;
  playerName: string | null;
}) =>
  line.playerName === 'No Touchdown' ||
  (line.market === 'player_1st_td' && !!line.playerName?.endsWith(' D/ST'));

/** Keeps each market's literal key while checking it against the definition. */
const defineMarkets = <T extends Record<string, MarketDefinition>>(
  markets: T,
) => markets;

export const MARKETS = defineMarkets({
  h2h: {
    label: 'Moneyline',
    category: 'game',
    shape: 'sides',
    stat: 'h2h',
  },
  spreads: {
    label: 'Spread',
    category: 'game',
    shape: 'sides',
    stat: 'spreads',
  },
  totals: {
    label: 'Total',
    category: 'game',
    shape: 'sides',
    stat: 'totals',
  },

  player_pass_yds: {
    label: 'Passing Yards',
    category: 'passing',
    shape: 'sides',
    stat: 'pass_yds',
  },
  player_pass_tds: {
    label: 'Passing Touchdowns',
    category: 'passing',
    shape: 'sides',
    stat: 'pass_tds',
  },
  player_pass_interceptions: {
    label: 'Interceptions Thrown',
    category: 'passing',
    shape: 'sides',
    stat: 'pass_int',
  },

  player_rush_yds: {
    label: 'Rushing Yards',
    category: 'rushing',
    shape: 'sides',
    stat: 'rush_yds',
  },
  player_rush_yds_alternate: {
    label: 'Rushing Yards',
    category: 'rushing',
    shape: 'ladder',
    stat: 'rush_yds',
  },
  player_rush_reception_yds: {
    label: 'Rushing + Receiving Yards',
    category: 'scrimmage',
    shape: 'sides',
    stat: 'rush_rec_yds',
  },

  player_reception_yds: {
    label: 'Receiving Yards',
    category: 'receiving',
    shape: 'sides',
    stat: 'rec_yds',
  },
  player_reception_yds_alternate: {
    label: 'Receiving Yards',
    category: 'receiving',
    shape: 'ladder',
    stat: 'rec_yds',
  },
  player_receptions: {
    label: 'Receptions',
    category: 'receiving',
    shape: 'sides',
    stat: 'receptions',
  },

  player_anytime_td: {
    label: 'Touchdowns',
    category: 'touchdowns',
    shape: 'yes',
    stat: 'tds',
  },
  player_tds_over: {
    label: 'Touchdowns',
    category: 'touchdowns',
    shape: 'ladder',
    stat: 'tds',
  },
  // Sleeper's weekly stats mark the game's first touchdown scorer.
  player_1st_td: {
    label: 'First Touchdown Scorer',
    category: 'touchdowns',
    shape: 'yes',
    stat: 'first_td',
  },
  // A defender's own sacks, from Sleeper's IDP stats, halves included.
  player_sacks: {
    label: 'Sacks',
    category: 'defense',
    shape: 'sides',
    stat: 'sacks',
  },
  player_field_goals: {
    label: 'Field Goals Made',
    category: 'kicking',
    shape: 'sides',
    stat: 'fgm',
  },
});

export type MarketKey = keyof typeof MARKETS;

export const PLAYER_MARKETS = (Object.keys(MARKETS) as MarketKey[]).filter(
  key => MARKETS[key].category !== 'game',
);

export const isMarketKey = (key: string): key is MarketKey => key in MARKETS;

const outcome = z.object({
  name: z.string(),
  /** The player, on a player market. */
  description: z.string().optional(),
  price: z.number(),
  point: z.number().optional(),
});

// Only what the board reads: the per-game odds leave out fields the week's
// odds carry, such as a bookmaker's last_update, and a field nothing reads
// must not reject a response that cost credits.
const bookmaker = z.object({
  key: z.string(),
  markets: z.array(z.object({ key: z.string(), outcomes: z.array(outcome) })),
});

/** An event as /events lists it. */
export const oddsApiEvent = z.object({
  id: z.string(),
  commence_time: z.string(),
  home_team: z.string(),
  away_team: z.string(),
});

/** An event with its prices, as /odds and /events/:id/odds return it. */
export const oddsApiEventOdds = oddsApiEvent.extend({
  bookmakers: z.array(bookmaker),
});

type OddsApiEvent = z.infer<typeof oddsApiEvent>;
export type OddsApiEventOdds = z.infer<typeof oddsApiEventOdds>;

/** A bet on offer, as a ParlayLine row stores it. */
export type OfferedLine = {
  eventId: string;
  market: MarketKey;
  category: MarketCategory;
  /** A team's full name, Over, Under or Yes. */
  selection: string;
  playerName: string | null;
  point: number | null;
  priceAmerican: number;
  /** Lines in one group are one bet; a parlay holds at most one of them. */
  group: string;
  /** What the group is: "Spread", "CeeDee Lamb Receiving Yards". */
  groupLabel: string;
  /** The bet itself, as short as the slip allows: "DAL -8.5", "100+". */
  label: string;
};

const signed = (point: number) =>
  point === 0 ? 'PK' : point > 0 ? `+${point}` : `${point}`;

/** An over at 99.5 is 100 or more. */
const atLeast = (point: number) => `${Math.floor(point) + 1}+`;

/**
 * Every line DraftKings offers on one event. Lines from other bookmakers and
 * markets outside the catalog are left out, and an alternate that repeats the
 * main line's point is dropped, so the same bet is never on the board twice.
 *
 * `abbreviation` turns a team's full name into its short form for labels.
 */
export function offeredLines(
  event: OddsApiEventOdds,
  abbreviation: (teamName: string) => string,
  bookmakerKey = 'draftkings',
): OfferedLine[] {
  const book = event.bookmakers.find(b => b.key === bookmakerKey);
  if (!book) return [];

  const lines: OfferedLine[] = [];
  for (const market of book.markets) {
    if (!isMarketKey(market.key)) continue;
    const definition: MarketDefinition = MARKETS[market.key];

    for (const o of market.outcomes) {
      if (
        leftOffBoard({ market: market.key, playerName: o.description ?? null })
      ) {
        continue;
      }
      const point = o.point ?? null;
      const player =
        definition.category === 'game' ? null : o.description ?? o.name;
      lines.push({
        eventId: event.id,
        market: market.key,
        category: definition.category,
        selection: o.name,
        playerName: player,
        point,
        priceAmerican: o.price,
        ...describe(
          market.key,
          definition,
          o.name,
          player,
          point,
          abbreviation,
        ),
        group:
          // Only one player can score first, so the whole market is one bet.
          definition.stat === 'first_td' || player === null
            ? `${event.id}:${definition.stat}`
            : `${event.id}:${definition.stat}:${player}`,
      });
    }
  }

  return withoutRepeatedAlternates(lines);
}

function describe(
  market: MarketKey,
  definition: MarketDefinition,
  selection: string,
  player: string | null,
  point: number | null,
  abbreviation: (teamName: string) => string,
): Pick<OfferedLine, 'groupLabel' | 'label'> {
  if (player === null) {
    const label =
      market === 'totals'
        ? `${selection} ${point}`
        : market === 'spreads' && point !== null
        ? `${abbreviation(selection)} ${signed(point)}`
        : abbreviation(selection);
    return { groupLabel: definition.label, label };
  }

  if (definition.stat === 'first_td') {
    return { groupLabel: definition.label, label: player };
  }
  const groupLabel = `${player} ${definition.label}`;
  if (market === 'player_anytime_td') {
    return { groupLabel, label: 'Anytime TD' };
  }
  if (market === 'player_tds_over' && point !== null) {
    return { groupLabel, label: `${atLeast(point)} TDs` };
  }
  if (definition.shape === 'ladder' && point !== null) {
    return { groupLabel, label: atLeast(point) };
  }
  return {
    groupLabel,
    label: point === null ? selection : `${selection} ${point}`,
  };
}

/**
 * DraftKings repeats the main line inside the alternate ladder at a slightly
 * different price. The main line, which has both sides, is the one kept.
 */
function withoutRepeatedAlternates(lines: OfferedLine[]): OfferedLine[] {
  const mainPoints = new Set(
    lines
      .filter(line => MARKETS[line.market].shape === 'sides')
      .map(line => `${line.group}|${line.selection}|${line.point}`),
  );
  return lines.filter(
    line =>
      MARKETS[line.market].shape !== 'ladder' ||
      !mainPoints.has(`${line.group}|${line.selection}|${line.point}`),
  );
}

/**
 * The stored NFL game an Odds API event is, by its teams and a kickoff within
 * a day, or nothing when the schedule does not have it yet.
 */
export function matchEventToGame<
  G extends {
    homeTeam: { name: string };
    awayTeam: { name: string };
    gameStartTime: Date;
  },
>(event: OddsApiEvent, games: G[]): G | undefined {
  const kickoff = new Date(event.commence_time).getTime();
  const DAY = 24 * 60 * 60 * 1000;
  return games.find(
    game =>
      game.homeTeam.name === event.home_team &&
      game.awayTeam.name === event.away_team &&
      Math.abs(game.gameStartTime.getTime() - kickoff) < DAY,
  );
}

/**
 * A player's name as both The Odds API and Sleeper can be matched on:
 * "Brian Thomas Jr" and "Brian Thomas", "A.J. Barner" and "AJ Barner".
 */
export function playerNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.'\u2019]/g, '')
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * One event with its game lines and props in one bookmaker each: The Odds
 * API returns them from separate endpoints.
 */
export function mergeEventOdds(
  event: OddsApiEvent,
  ...parts: (OddsApiEventOdds | null | undefined)[]
): OddsApiEventOdds {
  const books = new Map<string, OddsApiEventOdds['bookmakers'][number]>();
  for (const part of parts) {
    for (const book of part?.bookmakers ?? []) {
      const existing = books.get(book.key);
      books.set(
        book.key,
        existing
          ? { ...existing, markets: [...existing.markets, ...book.markets] }
          : book,
      );
    }
  }
  return {
    id: event.id,
    commence_time: event.commence_time,
    home_team: event.home_team,
    away_team: event.away_team,
    bookmakers: [...books.values()],
  };
}
