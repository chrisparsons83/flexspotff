import type { RecordedRound } from './postseason-2025';
import { vi } from 'vitest';

/**
 * A made-up DraftKings board for a recorded postseason round, in The Odds
 * API's shapes, with every number fixed so a test knows how each bet settles
 * against the real results:
 *
 * - Spreads are 3 either way, so a home team that won by exactly 3 (Denver
 *   over Buffalo in the 2025 Divisional round) is a push.
 * - Totals are 45.5.
 * - Each recorded quarterback has passing yards at 249.5, each top receiver
 *   receiving yards at 64.5, each top rusher rushing yards at 59.5, and every
 *   non-quarterback an anytime and a first touchdown line.
 * - The game's top pass rusher has sacks at 1.5, so a real 1.5 (Sheldon
 *   Rankins in the Wild Card round) pushes.
 * - One extra receiver per game, `inactivePlayer`, has a receiving line but no
 *   Sleeper stat line, so it settles void as a player who did not play.
 */
export const BOARD = {
  spread: 3,
  total: 45.5,
  passYards: 249.5,
  receivingYards: 64.5,
  rushingYards: 59.5,
  sacks: 1.5,
} as const;

export const PRICES = {
  favourite: -180,
  underdog: 150,
  spread: -110,
  total: -110,
  prop: -115,
  anytimeTd: 140,
  firstTd: 650,
} as const;

/** The Odds API's event id for a Sleeper game: word characters only. */
export const eventId = (sleeperGameId: string) => `evt${sleeperGameId}`;

/** The made-up backup on a team, who never plays. */
export const inactivePlayer = (team: string) => ({
  sleeperId: `inactive-${team}`,
  firstName: 'Inactive',
  lastName: `Backup ${team}`,
  fullName: `Inactive Backup ${team}`,
  position: 'WR',
  team,
});

/** As The Odds API spells names: "Brian Thomas Jr", no full stop. */
const oddsApiName = (fullName: string) => fullName.replace(/\.$/, '');

type Outcome = {
  name: string;
  description?: string;
  price: number;
  point?: number;
};

const book = (markets: { key: string; outcomes: Outcome[] }[]) => [
  {
    key: 'draftkings',
    title: 'DraftKings',
    last_update: '2026-01-05T12:00:00Z',
    markets,
  },
];

const overUnder = (player: string, point: number): Outcome[] => [
  { name: 'Over', description: player, price: PRICES.prop, point },
  { name: 'Under', description: player, price: PRICES.prop, point },
];

/** The board for the games of a round both of whose teams are known. */
export function roundBoard(
  round: RecordedRound,
  teamName: (abbreviation: string) => string | undefined,
) {
  const games = round.scores.filter(
    game =>
      teamName(game.metadata.home_team) && teamName(game.metadata.away_team),
  );

  const events = games.map(game => ({
    id: eventId(game.game_id),
    commence_time: new Date(game.metadata.date_time).toISOString(),
    home_team: teamName(game.metadata.home_team)!,
    away_team: teamName(game.metadata.away_team)!,
  }));

  const gameOdds = games.map((_, index) => {
    const { home_team, away_team } = events[index];
    return {
      ...events[index],
      bookmakers: book([
        {
          key: 'h2h',
          outcomes: [
            { name: away_team, price: PRICES.underdog },
            { name: home_team, price: PRICES.favourite },
          ],
        },
        {
          key: 'spreads',
          outcomes: [
            { name: away_team, price: PRICES.spread, point: BOARD.spread },
            { name: home_team, price: PRICES.spread, point: -BOARD.spread },
          ],
        },
        {
          key: 'totals',
          outcomes: [
            { name: 'Over', price: PRICES.total, point: BOARD.total },
            { name: 'Under', price: PRICES.total, point: BOARD.total },
          ],
        },
      ]),
    };
  });

  const props = Object.fromEntries(
    games.map((game, index) => {
      const players = round.players.filter(
        player => player.gameId === game.game_id,
      );
      const stats = (id: string) => round.stats[id] ?? {};
      const top = (field: string) =>
        [...players].sort(
          (a, b) =>
            (stats(b.sleeperId)[field] ?? 0) - (stats(a.sleeperId)[field] ?? 0),
        )[0];
      const sacker = top('idp_sack');
      const skill = players.filter(player =>
        ['RB', 'WR', 'TE'].includes(player.position),
      );
      const receivers = [
        ...skill.filter(player => (stats(player.sleeperId).rec_yd ?? 0) > 0),
        inactivePlayer(game.metadata.home_team),
      ];

      const markets = [
        {
          key: 'player_pass_yds',
          outcomes: players
            .filter(player => player.position === 'QB')
            .flatMap(player =>
              overUnder(oddsApiName(player.fullName), BOARD.passYards),
            ),
        },
        {
          key: 'player_reception_yds',
          outcomes: receivers.flatMap(player =>
            overUnder(oddsApiName(player.fullName), BOARD.receivingYards),
          ),
        },
        {
          key: 'player_rush_yds',
          outcomes: players
            .filter(player => player.position === 'RB')
            .flatMap(player =>
              overUnder(oddsApiName(player.fullName), BOARD.rushingYards),
            ),
        },
        {
          key: 'player_anytime_td',
          outcomes: skill.map(player => ({
            name: 'Yes',
            description: oddsApiName(player.fullName),
            price: PRICES.anytimeTd,
          })),
        },
        {
          key: 'player_1st_td',
          outcomes: skill.map(player => ({
            name: 'Yes',
            description: oddsApiName(player.fullName),
            price: PRICES.firstTd,
          })),
        },
        ...(sacker && (stats(sacker.sleeperId).idp_sack ?? 0) > 0
          ? [
              {
                key: 'player_sacks',
                outcomes: overUnder(oddsApiName(sacker.fullName), BOARD.sacks),
              },
            ]
          : []),
      ].filter(market => market.outcomes.length > 0);

      return [
        events[index].id,
        { ...events[index], bookmakers: book(markets) },
      ];
    }),
  );

  return { events, gameOdds, props };
}

/**
 * Sleeper's GraphQL scores answer for a round as it stood at `now`: a game not
 * yet kicked off is `pre_game` with no score, as Sleeper shows it.
 */
export function scoresAt(round: RecordedRound, now: Date) {
  return {
    scores: round.scores.map(game =>
      new Date(game.metadata.date_time) > now
        ? {
            ...game,
            status: game.status === 'canceled' ? 'canceled' : 'pre_game',
            metadata: { ...game.metadata, away_score: null, home_score: null },
          }
        : game,
    ),
  };
}

const reply = (body: unknown, cost = 0) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'x-requests-last': String(cost), 'x-requests-remaining': '480' },
  });

/**
 * Replaces `fetch` for a whole postseason: The Odds API answers from the
 * round's made-up board, Sleeper's stats from the recording. Anything else is
 * a test bug, and fails rather than reaching the network.
 */
export function stubPostseasonFetch(
  rounds: RecordedRound[],
  year: number,
  teamName: (abbreviation: string) => string | undefined,
) {
  const urls: URL[] = [];
  const boards = new Map(
    rounds.map(round => [round.week, roundBoard(round, teamName)]),
  );
  const byEvent = new Map(
    [...boards.values()].flatMap(board =>
      board.events.map(event => [event.id, board] as const),
    ),
  );

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);

    if (url.hostname === 'api.the-odds-api.com') {
      const props = /\/events\/(\w+)\/odds$/.exec(url.pathname);
      if (props) return reply(byEvent.get(props[1])!.props[props[1]], 12);
      // The client asks for a kickoff window; answer with that round's games.
      const from = new Date(url.searchParams.get('commenceTimeFrom')!);
      const to = new Date(url.searchParams.get('commenceTimeTo')!);
      const inWindow = <T extends { commence_time: string }>(events: T[]) =>
        events.filter(event => {
          const kickoff = new Date(event.commence_time);
          return kickoff >= from && kickoff <= to;
        });
      const all = [...boards.values()];
      if (url.pathname.endsWith('/events')) {
        return reply(inWindow(all.flatMap(board => board.events)));
      }
      return reply(inWindow(all.flatMap(board => board.gameOdds)), 3);
    }

    // The season the test stores the recorded games under, and no other.
    const stats = new RegExp(`^/v1/stats/nfl/post/${year}/(\\d)$`).exec(
      url.pathname,
    );
    if (url.hostname.endsWith('.sleeper.app') && stats) {
      const round = rounds.find(
        round => round.sleeperWeek === Number(stats[1]),
      );
      return reply(round?.stats ?? {});
    }

    throw new Error(`Unexpected fetch in a postseason test: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  return {
    fetchMock,
    oddsApiCalls: () =>
      urls.filter(url => url.hostname === 'api.the-odds-api.com'),
  };
}
