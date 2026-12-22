import {
  classifyBracket,
  type BracketKind,
  type ClassifiedBracketGame,
  type SleeperBracketEntry,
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

/** A roster's points in one round's Sleeper matchups. */
export type RosterPoints = { roster_id: number; points: number | null };

/**
 * Fills in the games Sleeper has not settled yet, from the final scores of the
 * round they were played in. A game Sleeper has already decided is left alone.
 * In the winners bracket the higher scorer advances, and in the losers bracket
 * the lower one does. A tie, or a missing score, leaves the game undecided.
 */
export function settleFromScores(
  brackets: LeagueBrackets,
  scoresByRound: Map<number, RosterPoints[]>,
): LeagueBrackets {
  return {
    WINNERS: settleBracket(brackets.WINNERS, 'WINNERS', scoresByRound),
    LOSERS: settleBracket(brackets.LOSERS, 'LOSERS', scoresByRound),
  };
}

/**
 * Settles one bracket round by round, so a game's slot can be filled from an
 * earlier game's settled winner. Games in the same round never feed each other.
 */
function settleBracket(
  entries: SleeperBracketJson | null,
  bracket: BracketKind,
  scoresByRound: Map<number, RosterPoints[]>,
): SleeperBracketJson | null {
  if (!entries) return null;

  const settled = new Map<number, SleeperBracketEntry>();
  for (const entry of [...entries].sort((a, b) => a.r - b.r)) {
    settled.set(entry.m, settleEntry(entry, bracket, scoresByRound, settled));
  }
  return entries.map(entry => settled.get(entry.m) ?? entry);
}

/** A side that Sleeper has not filled yet comes from the game it follows. */
function slotRoster(
  roster: number | null | undefined,
  from: SleeperBracketEntry['t1_from'],
  settled: Map<number, SleeperBracketEntry>,
): number | null {
  if (roster != null) return roster;
  if (from?.w == null) return null;
  return settled.get(from.w)?.w ?? null;
}

function settleEntry(
  entry: SleeperBracketEntry,
  bracket: BracketKind,
  scoresByRound: Map<number, RosterPoints[]>,
  settled: Map<number, SleeperBracketEntry>,
): SleeperBracketEntry {
  const top = slotRoster(entry.t1, entry.t1_from, settled);
  const bottom = slotRoster(entry.t2, entry.t2_from, settled);
  const game = { ...entry, t1: top, t2: bottom };

  const scores = scoresByRound.get(entry.r);
  if (game.w != null || !scores || top == null || bottom == null) return game;

  const topPoints = scores.find(score => score.roster_id === top)?.points;
  const bottomPoints = scores.find(score => score.roster_id === bottom)?.points;
  if (topPoints == null || bottomPoints == null) return game;
  if (topPoints === bottomPoints) return game;

  const topScored = topPoints > bottomPoints;
  const topAdvances = bracket === 'WINNERS' ? topScored : !topScored;
  return topAdvances
    ? { ...game, w: top, l: bottom }
    : { ...game, w: bottom, l: top };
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
