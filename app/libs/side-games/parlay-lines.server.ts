import {
  type LineScope,
  type ParlayLineInput,
  gamesWithLines,
  isGameLine,
  linesForGames,
} from '~/libs/parlay/lines';
import {
  type OddsApiUsage,
  fetchParlayOdds,
} from '~/libs/parlay/odds-api.server';
import { getParlayLineCoverage } from '~/models/parlayline.server';
import type { ParlayWeek } from '~/models/parlayweek.server';
import { getPlayersOnNflTeams } from '~/models/players.server';

type ParlayGame = Parameters<typeof linesForGames>[1][number];

type ParlayLinesFailureReason =
  | { kind: 'missing-api-key' }
  | { kind: 'all-kicked-off' }
  | { kind: 'api-error'; message: string };

type ParlayLinesResult =
  | {
      ok: true;
      lines: ParlayLineInput[];
      scope: LineScope;
      /** Games still to kick off that DraftKings has no game lines on. */
      gamesWithoutLines: number;
      /** Games whose props call failed; they are offered with game lines. */
      propFailures: number;
      /** The first failure's reason, for the admin. */
      propFailureReason: string | null;
      usage: OddsApiUsage;
    }
  | { ok: false; reason: ParlayLinesFailureReason };

/**
 * Fetches the board for the week's games that have not kicked off, as rows
 * ready to write. This is where the Odds API credits go, so the stored board
 * decides what is worth asking for: with `onlyMissing`, a game that already
 * has props is not asked for them again, and the week's game lines are read
 * from the copy the Spread Pool shares when it is fresh. That is how the
 * automation's six-hourly retry costs a few credits instead of a whole week's.
 * Without it, everything is priced again.
 *
 * Never throws for a missing key or a failed call; the caller turns the reason
 * into one alert or one admin message.
 */
export async function fetchParlayLinesResult(
  year: number,
  week: number,
  nflGames: ParlayGame[],
  {
    now = new Date(),
    parlayWeek = null,
    onlyMissing = false,
  }: {
    now?: Date;
    parlayWeek?: ParlayWeek | null;
    onlyMissing?: boolean;
  } = {},
): Promise<ParlayLinesResult> {
  if (!process.env.SPREADS_API_KEY) {
    return { ok: false, reason: { kind: 'missing-api-key' } };
  }

  const upcoming = nflGames.filter(game => game.gameStartTime > now);
  if (upcoming.length === 0) {
    return { ok: false, reason: { kind: 'all-kicked-off' } };
  }

  const stored =
    onlyMissing && parlayWeek
      ? gamesWithLines(await getParlayLineCoverage(parlayWeek.id))
      : { gameLines: new Set<string>(), props: new Set<string>() };
  const gameFor = (event: { home_team: string }) =>
    upcoming.find(game => game.homeTeam.name === event.home_team);

  try {
    const [odds, players] = await Promise.all([
      fetchParlayOdds({
        year,
        week,
        games: upcoming,
        now,
        refresh: !onlyMissing,
        propsFor: event => {
          const game = gameFor(event);
          return !!game && !stored.props.has(game.id);
        },
      }),
      getPlayersOnNflTeams(
        upcoming.flatMap(game => [game.homeTeamId, game.awayTeamId]),
      ),
    ]);

    const { lines, eventGames } = linesForGames(odds.events, upcoming, players);
    const gameIds = (eventIds: string[]) =>
      eventIds.flatMap(id => eventGames.get(id) ?? []);
    const scope: LineScope = {
      gameLines: gameIds(odds.gameLineEventIds),
      props: gameIds(odds.propEventIds),
    };

    const offered = new Set([
      ...stored.gameLines,
      ...lines.filter(line => isGameLine(line.market)).map(l => l.nflGameId),
    ]);

    return {
      ok: true,
      lines,
      scope,
      gamesWithoutLines: upcoming.filter(game => !offered.has(game.id)).length,
      propFailures: odds.propFailures.length,
      propFailureReason: odds.propFailures[0]?.message ?? null,
      usage: odds.usage,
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

export function parlayLinesFailureMessage(reason: ParlayLinesFailureReason) {
  switch (reason.kind) {
    case 'missing-api-key':
      return 'SPREADS_API_KEY is missing.';
    case 'all-kicked-off':
      return 'Every game this week has kicked off, so there is nothing left to bet on.';
    case 'api-error':
      return reason.message;
  }
}

/** "12 credits spent, 468 left", for alerts and admin messages. */
export function creditsMessage(usage: OddsApiUsage) {
  const left = usage.remaining === null ? '' : `, ${usage.remaining} left`;
  return `${usage.spent} Odds API ${
    usage.spent === 1 ? 'credit' : 'credits'
  } spent${left}`;
}
