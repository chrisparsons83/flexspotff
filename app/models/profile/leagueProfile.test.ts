import { postseasonColumns, postseasonTotals } from './leagueProfile';
import { describe, expect, it } from 'vitest';

const postseason = (
  playoffBracket: 'WINNERS' | 'LOSERS' | null,
  playoffWins = 0,
  playoffLosses = 0,
) => ({ playoffBracket, playoffWins, playoffLosses });

describe('postseasonColumns', () => {
  it('puts a Winners Bracket record under Playoffs and leaves Sacko a dash', () => {
    expect(postseasonColumns(postseason('WINNERS', 3, 1))).toEqual({
      playoffs: { wins: 3, losses: 1 },
      sacko: null,
    });
  });

  it('puts a Sacko Bracket record under Sacko and leaves Playoffs a dash', () => {
    expect(postseasonColumns(postseason('LOSERS', 1, 2))).toEqual({
      playoffs: null,
      sacko: { wins: 1, losses: 2 },
    });
  });

  it('shows a dash in both for a season with no bracket yet', () => {
    expect(postseasonColumns(postseason(null))).toEqual({
      playoffs: null,
      sacko: null,
    });
  });
});

describe('postseasonTotals', () => {
  // The member from the issue's screenshot: eight seasons, four in each bracket.
  const eightSeasons = [
    postseason('LOSERS', 1, 0),
    postseason('LOSERS', 1, 1),
    postseason('WINNERS', 0, 1),
    postseason('LOSERS', 1, 1),
    postseason('WINNERS', 3, 0),
    postseason('WINNERS', 0, 1),
    postseason('WINNERS', 0, 1),
    postseason('LOSERS', 1, 2),
  ];

  it('sums each column from its own bracket seasons', () => {
    expect(postseasonTotals(eightSeasons)).toEqual({
      playoffs: { wins: 3, losses: 3 },
      sacko: { wins: 4, losses: 4 },
    });
  });

  it('totals a column with no bracket seasons as null, not 0-0', () => {
    expect(
      postseasonTotals([postseason('WINNERS', 2, 1), postseason(null)]),
    ).toEqual({
      playoffs: { wins: 2, losses: 1 },
      sacko: null,
    });
  });

  it('has no totals for a member with no bracket seasons', () => {
    expect(postseasonTotals([postseason(null)])).toEqual({
      playoffs: null,
      sacko: null,
    });
  });
});
