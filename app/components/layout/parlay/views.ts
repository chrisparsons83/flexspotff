import type { ParlayGameView, ParlayLegView, ParlayLineView } from './types';
import { MARKETS, isMarketKey, leftOffBoard } from '~/libs/parlay/markets';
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

/**
 * A leg's two lines on a slip or card: the player and the bet first, so a
 * long slip scans by who it is on, then the market and the game.
 */
export function legText(leg: ParlayLegView) {
  if (!leg.playerName) {
    return { title: leg.label, detail: `${leg.groupLabel}, ${leg.gameLabel}` };
  }
  const market = isMarketKey(leg.market)
    ? MARKETS[leg.market].label
    : leg.groupLabel;
  return {
    // A first scorer's label is the player himself.
    title: leg.label.includes(leg.playerName)
      ? leg.label
      : `${leg.playerName} ${leg.label}`,
    detail: `${market}, ${leg.gameLabel}`,
  };
}

export function legView(line: StoredLine): ParlayLegView | null {
  const view = lineView(line);
  return view && { ...view, gameLabel: gameLabel(line.nflGame) };
}

/**
 * A leg in a sentence. Two games can share a total, so a leg that is not on a
 * player names its game.
 */
export function legName(line: StoredLine): string {
  const view = legView(line);
  if (!view) return line.label;
  const { title } = legText(view);
  return view.playerName ? title : `${title} (${view.gameLabel})`;
}

/** The board, one entry per game in kickoff order. */
export function gamesView(lines: StoredLine[]): ParlayGameView[] {
  const games = new Map<string, ParlayGameView>();
  for (const line of lines) {
    const view = leftOffBoard(line) ? null : lineView(line);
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
    game.lines = propOrder(sideOrder(game.lines, sample.awayTeam.name));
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

/** Within a tab, which stat comes first. A stat not listed keeps its place. */
const STAT_RANK: Record<string, number> = {
  pass_yds: 0,
  pass_tds: 1,
  pass_int: 2,
  rec_yds: 0,
  receptions: 1,
};

/**
 * Orders each prop tab: Passing by yards, touchdowns, interceptions, and
 * Receiving by yards then receptions. Within a stat the highest line comes
 * first, whatever the player's position, read from the bet's main line (or its
 * lowest alternate when it has only alternates), so a bet's lines stay
 * together.
 */
function propOrder(lines: ParlayLineView[]) {
  const categories = [...new Set(lines.map(line => line.category))];
  const groups = [...new Set(lines.map(line => line.group))];
  const height = new Map<string, number>();
  for (const group of groups) {
    const bet = lines.filter(line => line.group === group);
    const main = bet.filter(line => MARKETS[line.market].shape !== 'ladder');
    const points = (main.length > 0 ? main : bet).map(line => line.point ?? 0);
    height.set(group, Math.min(...points));
  }
  const rank = (line: ParlayLineView) => [
    categories.indexOf(line.category),
    STAT_RANK[MARKETS[line.market].stat] ?? 0,
    // Only props have a height to sort by; game lines keep their order.
    line.playerName === null ? 0 : -(height.get(line.group) ?? 0),
    groups.indexOf(line.group),
  ];
  return lines
    .map((line, index) => ({ line, key: [...rank(line), index] }))
    .sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
      }
      return 0;
    })
    .map(({ line }) => line);
}
