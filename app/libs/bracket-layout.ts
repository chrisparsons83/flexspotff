/**
 * Where each game of a bracket sits on the page, and which lines join them.
 *
 * Columns are rounds, left to right. Within a column a game's row is measured
 * in game-heights from the top and may be fractional: a game is centred between
 * the two that feed it, which is what makes the lines meet it squarely. Working
 * the position out from the stored links rather than measuring the page means
 * the bracket draws the same on the server as in the browser.
 *
 * The lines follow the games' winner links, so they run from each game to the
 * game its moving-on team plays next. Placement games are fed by losers, have no
 * such links, and are stacked below the main games in their column.
 */

export type LayoutGame = {
  matchupId: number;
  round: number;
  /** On the path to the bracket's outcome, as opposed to a placement game. */
  countsTowardRecord: boolean;
  topFromMatchupId: number | null;
  bottomFromMatchupId: number | null;
};

export type BracketLayout = {
  /** The rounds present, in order; a game's `column` indexes this. */
  columns: number[];
  positions: Map<number, { column: number; row: number }>;
  connectors: { from: number; to: number }[];
  /** How many rows tall the bracket needs to be. */
  rowCount: number;
};

export function layoutBracket(games: LayoutGame[]): BracketLayout {
  const byId = new Map(games.map(game => [game.matchupId, game]));
  const columns = [...new Set(games.map(game => game.round))].sort(
    (a, b) => a - b,
  );

  // A feeder that is not in this bracket, or that is the game itself, is
  // external data gone wrong rather than something to draw.
  const feeders = (game: LayoutGame) =>
    [game.topFromMatchupId, game.bottomFromMatchupId].filter(
      (id): id is number =>
        id !== null && id !== game.matchupId && byId.has(id),
    );

  const connectors = games.flatMap(game =>
    feeders(game).map(from => ({ from, to: game.matchupId })),
  );

  const hasOutgoing = new Set(connectors.map(connector => connector.from));
  const isMain = (game: LayoutGame) =>
    game.countsTowardRecord ||
    hasOutgoing.has(game.matchupId) ||
    feeders(game).length > 0;

  const rows = new Map<number, number>();
  let nextLeaf = 0;

  const place = (game: LayoutGame, trail: Set<number>): void => {
    if (rows.has(game.matchupId) || trail.has(game.matchupId)) return;
    const path = new Set(trail).add(game.matchupId);

    const placed = feeders(game).flatMap(id => {
      place(byId.get(id)!, path);
      const row = rows.get(id);
      return row === undefined ? [] : [row];
    });

    // A game nobody feeds takes the next free row; any other is centred on its
    // feeders, which for a game with a bye is just the one.
    rows.set(
      game.matchupId,
      placed.length > 0
        ? placed.reduce((sum, row) => sum + row, 0) / placed.length
        : nextLeaf++,
    );
  };

  const mainGames = games.filter(isMain);
  // The last games first, so the bracket stacks one title run after another.
  const roots = mainGames
    .filter(game => !hasOutgoing.has(game.matchupId))
    .sort((a, b) => a.matchupId - b.matchupId);
  for (const root of roots) place(root, new Set());
  // Games left over are only reachable through a cycle.
  for (const game of mainGames) place(game, new Set());

  const columnOf = (game: LayoutGame) => columns.indexOf(game.round);
  const nextFree = new Map<number, number>();
  for (const game of mainGames) {
    const column = columnOf(game);
    nextFree.set(
      column,
      Math.max(nextFree.get(column) ?? 0, rows.get(game.matchupId)! + 1),
    );
  }
  for (const game of games.filter(game => !isMain(game))) {
    const column = columnOf(game);
    const row = nextFree.get(column) ?? 0;
    rows.set(game.matchupId, row);
    nextFree.set(column, row + 1);
  }

  const positions = new Map(
    games.map(game => [
      game.matchupId,
      { column: columnOf(game), row: rows.get(game.matchupId)! },
    ]),
  );
  const rowCount =
    games.length === 0 ? 0 : Math.ceil(Math.max(...rows.values()) + 1);

  return { columns, positions, connectors, rowCount };
}
