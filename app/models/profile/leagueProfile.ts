import type { SeasonRow } from './league.server';

/**
 * The League tab's sums that the page itself runs - kept apart from
 * `league.server.ts` so the browser can import them.
 */

export type BracketRecord = { wins: number; losses: number };

/** The two postseason columns of a season row. Null where a column has no record. */
export type PostseasonColumns = {
  playoffs: BracketRecord | null;
  sacko: BracketRecord | null;
};

export type PostseasonSeason = Pick<
  SeasonRow,
  'playoffBracket' | 'playoffWins' | 'playoffLosses'
>;

/**
 * Which postseason column a season's record belongs in: the one for the
 * bracket they were in. A season with no bracket yet fills neither column.
 */
export function postseasonColumns(season: PostseasonSeason): PostseasonColumns {
  const record = { wins: season.playoffWins, losses: season.playoffLosses };

  return {
    playoffs: season.playoffBracket === 'WINNERS' ? record : null,
    sacko: season.playoffBracket === 'LOSERS' ? record : null,
  };
}

/**
 * Each postseason column summed from its own bracket's seasons. A column no
 * season was in is null, so it reads as a dash rather than an 0-0 record.
 *
 * The two are never added together: each matches its own record in the Career
 * section, and a sum of both would match neither.
 */
export function postseasonTotals(
  seasons: PostseasonSeason[],
): PostseasonColumns {
  const columns = seasons.map(postseasonColumns);

  const sumColumn = (column: keyof PostseasonColumns): BracketRecord | null => {
    const records = columns
      .map(season => season[column])
      .filter((record): record is BracketRecord => record !== null);
    if (records.length === 0) return null;

    return {
      wins: records.reduce((sum, record) => sum + record.wins, 0),
      losses: records.reduce((sum, record) => sum + record.losses, 0),
    };
  };

  return { playoffs: sumColumn('playoffs'), sacko: sumColumn('sacko') };
}
