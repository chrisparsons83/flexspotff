import type { ParlayGameView, ParlayLegView, ParlayLineView } from './types';
import { MARKETS, isMarketKey } from '~/libs/parlay/markets';
import type { ParlayLegResult } from '~/libs/parlay/odds';

type Team = { name: string; mascot: string; sleeperId: string };

/** A stored ParlayLine with its game, as the loaders read it. */
export type StoredLine = {
  id: string;
  nflGameId: string;
  oddsApiEventId: string;
  market: string;
  selection: string;
  playerName: string | null;
  playerTeam: string | null;
  point: number | null;
  priceAmerican: number;
  group: string;
  groupLabel: string;
  label: string;
  result: ParlayLegResult;
  nflGame: {
    id: string;
    gameStartTime: Date;
    homeTeam: Team;
    awayTeam: Team;
  };
};

function lineView(line: StoredLine): ParlayLineView | null {
  if (!isMarketKey(line.market)) return null;
  return {
    id: line.id,
    gameId: line.nflGameId,
    eventId: line.oddsApiEventId,
    market: line.market,
    category: MARKETS[line.market].category,
    selection: line.selection,
    playerName: line.playerName,
    playerTeam: line.playerTeam,
    point: line.point,
    priceAmerican: line.priceAmerican,
    group: line.group,
    groupLabel: line.groupLabel,
    label: line.label,
    kickoff: line.nflGame.gameStartTime,
    result: line.result,
  };
}

const gameLabel = (game: StoredLine['nflGame']) =>
  `${game.awayTeam.mascot} at ${game.homeTeam.mascot}`;

export function legView(line: StoredLine): ParlayLegView | null {
  const view = lineView(line);
  return view && { ...view, gameLabel: gameLabel(line.nflGame) };
}

/** The board, one entry per game in kickoff order. */
export function gamesView(lines: StoredLine[]): ParlayGameView[] {
  const games = new Map<string, ParlayGameView>();
  for (const line of lines) {
    const view = lineView(line);
    if (!view) continue;
    const game = games.get(line.nflGameId) ?? {
      id: line.nflGameId,
      awayTeam: line.nflGame.awayTeam.mascot,
      homeTeam: line.nflGame.homeTeam.mascot,
      kickoff: line.nflGame.gameStartTime,
      lines: [],
    };
    game.lines.push(view);
    games.set(line.nflGameId, game);
  }
  for (const game of games.values()) {
    const sample = lines.find(line => line.nflGameId === game.id)!.nflGame;
    game.lines = sideOrder(game.lines, sample.awayTeam.name);
  }
  return [...games.values()].sort(
    (a, b) => a.kickoff.getTime() - b.kickoff.getTime(),
  );
}

/**
 * DraftKings sends a bet's sides in no fixed order. Every bet reads the same
 * way on the board: away team before home, Over before Under, and a ladder
 * from its lowest number up. Bets keep the order they first appear in.
 */
function sideOrder(lines: ParlayLineView[], awayTeam: string) {
  const groups = [...new Set(lines.map(line => line.group))];
  const side = (line: ParlayLineView) =>
    line.selection === awayTeam || line.selection === 'Over' ? 0 : 1;
  return [...lines].sort(
    (a, b) =>
      groups.indexOf(a.group) - groups.indexOf(b.group) ||
      side(a) - side(b) ||
      (a.point ?? 0) - (b.point ?? 0),
  );
}
