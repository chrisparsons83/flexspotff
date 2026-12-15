import type { WriteupGame } from './games';
import type { Placeholder, PlaceholderState, WriteupMember } from './text';
import type { WeekSummary } from '~/libs/survivor/views';

/**
 * A side game week's figures, as a writeup and the page beside it show them.
 * "Overall" is always through this week, never a later one.
 */

export type StandingsRow = WriteupMember & {
  userId: string;
  username: string | null;
  rank: number;
  score: number;
  /** The score as the game's standings write it. */
  label: string;
};

export type OverallRow = StandingsRow & {
  /** The rank a week earlier, or null for someone who was not ranked yet. */
  previousRank: number | null;
};

/** The colour a result is shown in. */
export type Tone = 'positive' | 'negative' | null;

/** What everyone picked that week, and how it did. */
export type Breakdown =
  | {
      kind: 'quarterbacks';
      lists: {
        title: string;
        rows: { key: string; name: string; points: number; pickers: number }[];
      }[];
    }
  | {
      kind: 'bets';
      rows: {
        key: string;
        /** The team and its spread: "Chiefs -3.5". */
        team: string;
        amount: number;
        bettors: number;
        result: string;
        tone: Tone;
      }[];
    }
  | {
      kind: 'teams';
      rows: {
        key: string;
        team: string;
        pickers: number;
        result: string;
        tone: Tone;
      }[];
    }
  | {
      kind: 'lineups';
      lineups: {
        member: WriteupMember;
        label: string;
        players: { slot: string; name: string; points: number }[];
      }[];
    };

type CommonFigures = {
  year: number;
  week: number;
  /** Why the week cannot be posted yet, or null once it is scored. */
  notReady: string | null;
};

export type WeeklyFigures = CommonFigures & {
  game: Exclude<WriteupGame, 'SURVIVOR'>;
  results: StandingsRow[];
  overall: OverallRow[];
  breakdown: Breakdown;
};

export type SurvivorPoolFigures = {
  id: string;
  name: string;
  /** Null when nobody has picked that week yet. */
  summary: WeekSummary | null;
  /** Who went out that week, and on which team, or null for no pick. */
  out: { member: WriteupMember; team: string | null }[];
  left: WriteupMember[];
  /** Who won, in the week the pool was decided. Null in any other week. */
  winners: WriteupMember[] | null;
};

export type SurvivorFigures = CommonFigures & {
  game: 'SURVIVOR';
  pools: SurvivorPoolFigures[];
};

export type WriteupFigures = WeeklyFigures | SurvivorFigures;

/**
 * The rows that say something: never a 0 in Locks, where a week with a loss is
 * worth nothing, and none at all while a week that is not scored is all 0s.
 */
export function countingRows<Row extends StandingsRow>(
  { game, notReady }: Pick<WeeklyFigures, 'game' | 'notReady'>,
  rows: Row[],
): Row[] {
  if (game === 'LOCKS') return rows.filter(row => row.score > 0);
  if (notReady && rows.every(row => row.score === 0)) return [];
  return rows;
}

const firstPlace = (rows: StandingsRow[]) =>
  rows
    .filter(row => row.rank === 1)
    .map(({ discordId, name }) => ({ discordId, name }));

/** Who a placeholder names this week, or why it has nobody to name. */
export function resolvePlaceholder(
  figures: WriteupFigures,
  placeholder: Placeholder,
): PlaceholderState {
  const nobody = `{${placeholder}} has nobody to name`;

  if (figures.game === 'SURVIVOR') {
    if (placeholder === 'leader') {
      return { reason: `${nobody}: Survivor has no overall leader.` };
    }
    const winners = figures.pools.flatMap(pool => pool.winners ?? []);
    return winners.length > 0
      ? { members: winners }
      : {
          reason: `${nobody}: no Survivor pool was decided in week ${figures.week}.`,
        };
  }

  const rows = placeholder === 'winner' ? figures.results : figures.overall;
  const members = firstPlace(countingRows(figures, rows));
  if (members.length > 0) return { members };
  if (figures.game === 'LOCKS' && rows.length > 0) {
    return {
      reason:
        placeholder === 'winner'
          ? `${nobody}: everyone scored 0 in week ${figures.week}.`
          : `${nobody}: everyone has 0 points through week ${figures.week}.`,
    };
  }
  return {
    reason: `${nobody}: there are no scores for week ${figures.week} yet.`,
  };
}
