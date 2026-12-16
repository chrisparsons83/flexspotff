import {
  GAME_MARKETS,
  type OddsApiEventOdds,
  matchEventToGame,
  offeredLines,
  playerNameKey,
} from './markets';

/** A ParlayLine row as the opener writes it, before it belongs to a week. */
export type ParlayLineInput = {
  nflGameId: string;
  oddsApiEventId: string;
  bookmaker: string;
  market: string;
  selection: string;
  playerName: string | null;
  playerId: string | null;
  /** The matched player's team's full name, for same-game pricing. */
  playerTeam: string | null;
  point: number | null;
  priceAmerican: number;
  group: string;
  groupLabel: string;
  label: string;
};

/** What a fetch covered: the NFL games whose game lines or props came back. */
export type LineScope = { gameLines: string[]; props: string[] };

type Team = { name: string; sleeperId: string };
type Game = {
  id: string;
  gameStartTime: Date;
  homeTeamId: string;
  awayTeamId: string;
  homeTeam: Team;
  awayTeam: Team;
};
type Player = { id: string; fullName: string; currentNFLTeamId: string | null };

const BOOKMAKER = 'draftkings';

/**
 * The rows the week's events offer, each tied to its NFL game and, for a prop,
 * to the one player on either team whose name matches. An event that matches
 * no stored game is dropped, as is a prop whose player cannot be told apart;
 * the latter is still offered, but settled by hand.
 */
export function linesForGames(
  events: OddsApiEventOdds[],
  games: Game[],
  players: Player[],
): { lines: ParlayLineInput[]; eventGames: Map<string, string> } {
  const abbreviations = new Map<string, string>();
  for (const game of games) {
    abbreviations.set(game.homeTeam.name, game.homeTeam.sleeperId);
    abbreviations.set(game.awayTeam.name, game.awayTeam.sleeperId);
  }
  const abbreviation = (name: string) => abbreviations.get(name) ?? name;

  const lines: ParlayLineInput[] = [];
  const eventGames = new Map<string, string>();
  for (const event of events) {
    const game = matchEventToGame(event, games);
    if (!game) continue;
    eventGames.set(event.id, game.id);

    const findPlayer = playerFinder(players, [
      game.homeTeamId,
      game.awayTeamId,
    ]);
    const teamName = (teamId: string | null) =>
      teamId === game.homeTeamId
        ? game.homeTeam.name
        : teamId === game.awayTeamId
        ? game.awayTeam.name
        : null;
    const matched = (name: string | null) => {
      const player = name ? findPlayer(name) : null;
      return {
        playerId: player?.id ?? null,
        playerTeam: player ? teamName(player.currentNFLTeamId) : null,
      };
    };
    for (const line of offeredLines(event, abbreviation, BOOKMAKER)) {
      lines.push({
        nflGameId: game.id,
        oddsApiEventId: event.id,
        bookmaker: BOOKMAKER,
        market: line.market,
        selection: line.selection,
        playerName: line.playerName,
        ...matched(line.playerName),
        point: line.point,
        priceAmerican: line.priceAmerican,
        group: line.group,
        groupLabel: line.groupLabel,
        label: line.label,
      });
    }
  }
  return { lines, eventGames };
}

function playerFinder(players: Player[], teamIds: string[]) {
  const byName = new Map<string, Player[]>();
  for (const player of players) {
    if (!player.currentNFLTeamId || !teamIds.includes(player.currentNFLTeamId))
      continue;
    const key = playerNameKey(player.fullName);
    byName.set(key, [...(byName.get(key) ?? []), player]);
  }
  return (name: string) => {
    // DraftKings' "Dallas Cowboys D/ST" is Sleeper's "Dallas Cowboys".
    const key = playerNameKey(name.replace(/ D\/ST$/, ''));
    const matches = byName.get(key) ?? [];
    return matches.length === 1 ? matches[0] : null;
  };
}

export const isGameLine = (market: string) =>
  (GAME_MARKETS as readonly string[]).includes(market);

/** One bet at one number: the same key at a new price is a moved line. */
export const lineKey = (line: {
  nflGameId: string;
  market: string;
  selection: string;
  playerName: string | null;
  point: number | null;
}) =>
  [
    line.nflGameId,
    line.market,
    line.selection,
    line.playerName ?? '',
    line.point ?? '',
  ].join('|');

/**
 * What a fetch changes about the stored board. A saved parlay keeps the odds
 * it was saved at, so a stored line is never re-priced: one the fetch offers
 * at a new price is withdrawn, and the new price goes on the board as a line
 * of its own. One the fetch covered but no longer offers is withdrawn too. A
 * line outside the fetch's scope, such as a game that has kicked off or whose
 * props failed, is left exactly as it was.
 */
export function diffLines<
  T extends { id: string; priceAmerican: number } & Parameters<
    typeof lineKey
  >[0],
>(existing: T[], incoming: ParlayLineInput[], scope: LineScope) {
  const covered = (line: { nflGameId: string; market: string }) =>
    isGameLine(line.market)
      ? scope.gameLines.includes(line.nflGameId)
      : scope.props.includes(line.nflGameId);

  const offered = new Map(incoming.map(line => [lineKey(line), line]));
  const kept = new Set<string>();
  const withdraw: string[] = [];
  for (const line of existing) {
    const key = lineKey(line);
    const fresh = covered(line) ? offered.get(key) : undefined;
    if (fresh && fresh.priceAmerican !== line.priceAmerican) {
      // Parlays already on this line keep its price; the new price goes on
      // the board as a line of its own.
      withdraw.push(line.id);
    } else if (fresh) {
      kept.add(key);
    } else if (covered(line)) {
      withdraw.push(line.id);
    } else {
      kept.add(key);
    }
  }

  return {
    withdraw,
    create: incoming.filter(line => covered(line) && !kept.has(lineKey(line))),
  };
}

/** The games a week's stored lines already cover, for a cheaper retry. */
export function gamesWithLines(lines: { nflGameId: string; market: string }[]) {
  const gameLines = new Set<string>();
  const props = new Set<string>();
  for (const line of lines) {
    (isGameLine(line.market) ? gameLines : props).add(line.nflGameId);
  }
  return { gameLines, props };
}
