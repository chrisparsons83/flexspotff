import {
  classifyBracket,
  type BracketKind,
  type ClassifiedBracketGame,
  type SleeperBracketJson,
} from '~/libs/bracket';

/**
 * The rounds that eliminate teams. Round 3 is the finals, and the season is over
 * for both teams either way.
 */
export const ELIMINATION_ROUNDS = [1, 2];
export const FINAL_ROUND = 3;

/** A team's result in one path game, for the bracket and round it was in. */
export type PathResult = {
  rosterId: number;
  bracket: BracketKind;
  round: number;
};

export type PathResults = {
  /** Teams that can no longer win the league or finish as the sacko. */
  eliminated: PathResult[];
  advanced: PathResult[];
};

export type LeagueBrackets = Record<BracketKind, SleeperBracketJson | null>;

const KINDS: BracketKind[] = ['WINNERS', 'LOSERS'];

/**
 * A round's games on the path to the title or the sacko. Placement games are
 * left out, and so is the deciding game itself, should a small league reach it
 * this early.
 */
const pathGames = (
  brackets: LeagueBrackets,
  bracket: BracketKind,
  round: number,
) =>
  classifyBracket(brackets[bracket] ?? [], bracket).games.filter(
    game =>
      game.round === round && game.countsTowardRecord && !game.isTitleGame,
  );

/** Who moved on and who did not, or null while the game is undecided. */
function readResult(game: ClassifiedBracketGame) {
  const { topRosterId, bottomRosterId, advancingRosterId } = game;
  if (topRosterId === null || bottomRosterId === null) return null;
  if (advancingRosterId === topRosterId) {
    return { advanced: topRosterId, eliminated: bottomRosterId };
  }
  if (advancingRosterId === bottomRosterId) {
    return { advanced: bottomRosterId, eliminated: topRosterId };
  }
  return null;
}

/**
 * Reads who is eliminated from both brackets. Both work the same way, since the
 * losers bracket advances the lower scorer: whoever did not advance is out.
 *
 * Only `rounds` are read, so a result Sleeper shows before a round's week is over
 * is left out by the caller.
 */
export function readPathResults(
  brackets: LeagueBrackets,
  rounds: number[],
): PathResults {
  const results: PathResults = { eliminated: [], advanced: [] };

  for (const bracket of KINDS) {
    for (const round of rounds) {
      for (const game of pathGames(brackets, bracket, round)) {
        const result = readResult(game);
        if (!result) continue;
        results.advanced.push({ rosterId: result.advanced, bracket, round });
        results.eliminated.push({
          rosterId: result.eliminated,
          bracket,
          round,
        });
      }
    }
  }

  return results;
}

/**
 * Whether a round still has a path game without a result. A bracket with no path
 * games at all has not been generated yet, so nothing in it is decided.
 */
export function hasUndecidedGame(
  brackets: LeagueBrackets,
  round: number,
): boolean {
  return KINDS.some(bracket => {
    const games = pathGames(brackets, bracket, round);
    return games.length === 0 || games.some(game => !readResult(game));
  });
}
