import type { OfferedLine } from '~/libs/parlay/markets';
import type { ParlayLegResult } from '~/libs/parlay/odds';
import type { SlipLine } from '~/libs/parlay/slip';

/** A bet on offer for the week, as the entry page shows it. */
export type ParlayLineView = OfferedLine &
  SlipLine & {
    gameId: string;
    /** The player's team's full name, for same-game pricing. */
    playerTeam: string | null;
    /** Settled result, once the game is complete. */
    result?: ParlayLegResult;
  };

export type ParlayGameView = {
  id: string;
  awayTeam: string;
  homeTeam: string;
  kickoff: Date;
  lines: ParlayLineView[];
};

/** A leg as the slip and a saved parlay show it, with its game named. */
export type ParlayLegView = ParlayLineView & { gameLabel: string };
