import {
  aggregateCareerStats,
  aggregatePlayoffSeasons,
  aggregateCupStats,
  aggregatePlayoffStats,
  buildLeagueHighlights,
  computeStreak,
  medianGames,
  memberSinceYear,
  pairTeamGames,
  settledLeagueGames,
  totalGames,
  winPct,
} from './shared.server';
import fs from 'fs';
import { describe, expect, it } from 'vitest';
import { classifyBracket } from '~/libs/bracket';

const team = (
  userId: string | null,
  overrides: Partial<{
    wins: number;
    losses: number;
    ties: number;
    pointsFor: number;
    pointsAgainst: number;
    medianWins: number;
    medianLosses: number;
    medianTies: number;
    name: string;
  }> = {},
) => ({
  userId,
  user: { discordName: overrides.name ?? 'Member' },
  wins: overrides.wins ?? 0,
  losses: overrides.losses ?? 0,
  ties: overrides.ties ?? 0,
  pointsFor: overrides.pointsFor ?? 0,
  pointsAgainst: overrides.pointsAgainst ?? 0,
  medianWins: overrides.medianWins ?? 0,
  medianLosses: overrides.medianLosses ?? 0,
  medianTies: overrides.medianTies ?? 0,
});

describe('record helpers', () => {
  it('counts head-to-head games and ignores median games', () => {
    expect(totalGames({ wins: 7, losses: 5, ties: 1 })).toBe(13);
  });

  it('returns zero win pct rather than dividing by zero', () => {
    expect(winPct({ wins: 0, losses: 0, ties: 0 })).toBe(0);
  });

  it('treats a tie as neither a win nor a loss', () => {
    expect(winPct({ wins: 6, losses: 6, ties: 1 })).toBeCloseTo(6 / 13);
  });

  it('counts median games separately', () => {
    expect(medianGames({ medianWins: 7, medianLosses: 6, medianTies: 0 })).toBe(
      13,
    );
  });
});

describe('aggregateCareerStats', () => {
  it('sums a member seasons into one career line', () => {
    const careers = aggregateCareerStats([
      team('u1', { wins: 8, losses: 5, pointsFor: 1500, medianWins: 7 }),
      team('u1', { wins: 6, losses: 7, pointsFor: 1400, medianWins: 6 }),
    ]);

    expect(careers.get('u1')).toMatchObject({
      seasons: 2,
      wins: 14,
      losses: 12,
      pointsFor: 2900,
      medianWins: 13,
    });
  });

  // Unclaimed Sleeper rosters would otherwise show up as a phantom member.
  it('skips teams with no member attached', () => {
    const careers = aggregateCareerStats([
      team(null, { wins: 10 }),
      team('u1', { wins: 3 }),
    ]);

    expect(careers.size).toBe(1);
    expect(careers.get('u1')!.wins).toBe(3);
  });

  it('keeps members apart', () => {
    const careers = aggregateCareerStats([
      team('u1', { wins: 9, name: 'Alex' }),
      team('u2', { wins: 4, name: 'Sam' }),
    ]);

    expect(careers.get('u1')!.name).toBe('Alex');
    expect(careers.get('u2')!.name).toBe('Sam');
  });

  it('falls back to Unknown when a member has no display name', () => {
    const careers = aggregateCareerStats([
      { ...team('u1'), user: { discordName: null } },
    ]);

    expect(careers.get('u1')!.name).toBe('Unknown');
  });
});

describe('pairTeamGames', () => {
  const game = (
    teamId: string,
    week: number,
    sleeperMatchupId: number,
    pointsScored: number,
    leagueId = 'league-1',
  ) => ({
    teamId,
    week,
    sleeperMatchupId,
    pointsScored,
    team: { leagueId },
  });

  it('returns both sides of a matchup with results resolved', () => {
    const paired = pairTeamGames([game('a', 1, 1, 120), game('b', 1, 1, 100)]);

    expect(paired).toHaveLength(2);
    expect(paired.find(p => p.game.teamId === 'a')!.result).toBe('W');
    expect(paired.find(p => p.game.teamId === 'b')!.result).toBe('L');
  });

  it('marks equal scores as ties on both sides', () => {
    const paired = pairTeamGames([game('a', 1, 1, 100), game('b', 1, 1, 100)]);

    expect(paired.map(p => p.result)).toEqual(['T', 'T']);
  });

  // Sleeper reuses matchup ids every week. Without the week in the key, these
  // four games collapse into one group and nothing pairs at all - the bug that
  // silently emptied the streak records before.
  it('keeps the same matchup id in different weeks apart', () => {
    const paired = pairTeamGames([
      game('a', 1, 1, 120),
      game('b', 1, 1, 100),
      game('a', 2, 1, 90),
      game('b', 2, 1, 110),
    ]);

    expect(paired).toHaveLength(4);
    const week2 = paired.filter(p => p.game.week === 2);
    expect(week2.find(p => p.game.teamId === 'a')!.result).toBe('L');
  });

  it('keeps the same matchup id in different leagues apart', () => {
    const paired = pairTeamGames([
      game('a', 1, 1, 120, 'league-1'),
      game('b', 1, 1, 100, 'league-1'),
      game('c', 1, 1, 90, 'league-2'),
      game('d', 1, 1, 95, 'league-2'),
    ]);

    expect(paired).toHaveLength(4);
    expect(paired.find(p => p.game.teamId === 'c')!.opponent.teamId).toBe('d');
  });

  it('drops a game with no opponent', () => {
    expect(pairTeamGames([game('a', 1, 1, 120)])).toEqual([]);
  });

  // Sleeper reports no matchup id for a bye or a team sitting out the
  // postseason, and the sync stores -1. Two such rows in one league-week share
  // a key and would otherwise pair into a game that never happened.
  it('never pairs teams that had no opponent', () => {
    expect(pairTeamGames([game('a', 15, -1, 0), game('b', 15, -1, 0)])).toEqual(
      [],
    );
  });

  it('drops a group with more than two teams', () => {
    const paired = pairTeamGames([
      game('a', 1, 1, 120),
      game('b', 1, 1, 100),
      game('c', 1, 1, 90),
    ]);

    expect(paired).toEqual([]);
  });
});

describe('settledLeagueGames', () => {
  const game = (
    teamId: string,
    year: number,
    week: number,
    pointsScored: number,
  ) => ({
    teamId,
    week,
    sleeperMatchupId: 1,
    pointsScored,
    team: { leagueId: `league-${year}`, league: { year } },
  });

  // Week 5 of 2026: weeks 1-4 are final, week 5 has started.
  const midSeason = { inProgressYear: 2026, settledWeek: 4 };

  it('keeps settled weeks and past seasons', () => {
    const pairs = settledLeagueGames(
      [
        game('a', 2026, 4, 110),
        game('b', 2026, 4, 95),
        game('a', 2025, 16, 120),
        game('b', 2025, 16, 130),
      ],
      midSeason,
    );

    expect(pairs).toHaveLength(4);
  });

  it('leaves out the week being played, so a partial score is not a loss', () => {
    const pairs = settledLeagueGames(
      [game('a', 2026, 5, 14.2), game('b', 2026, 5, 31.6)],
      midSeason,
    );

    expect(pairs).toEqual([]);
  });

  it('leaves out a week nobody has scored in', () => {
    const pairs = settledLeagueGames(
      [game('a', 2025, 3, 0), game('b', 2025, 3, 0)],
      midSeason,
    );

    expect(pairs).toEqual([]);
  });

  it('counts every week once no season is being played', () => {
    const pairs = settledLeagueGames(
      [game('a', 2026, 17, 101), game('b', 2026, 17, 99)],
      { inProgressYear: null, settledWeek: 0 },
    );

    expect(pairs).toHaveLength(2);
  });
});

describe('buildLeagueHighlights', () => {
  it('finds best and worst weeks, streaks and the weekly average', () => {
    const highlights = buildLeagueHighlights([
      { year: 2026, week: 2, pointsScored: 90, result: 'L' },
      { year: 2025, week: 17, pointsScored: 140, result: 'W' },
      { year: 2026, week: 1, pointsScored: 120, result: 'W' },
      { year: 2025, week: 16, pointsScored: 110, result: 'W' },
    ]);

    expect(highlights.bestWeek).toEqual({ points: 140, year: 2025, week: 17 });
    expect(highlights.worstWeek).toEqual({ points: 90, year: 2026, week: 2 });
    // 2025 wk16, 2025 wk17, 2026 wk1 run together across the season break.
    expect(highlights.longestWinStreak).toBe(3);
    expect(highlights.longestLossStreak).toBe(1);
    expect(highlights.averagePointsPerGame).toBe(115);
  });

  it('ignores a zero, which is an unplayed week', () => {
    const highlights = buildLeagueHighlights([
      { year: 2026, week: 1, pointsScored: 0, result: 'L' },
    ]);

    expect(highlights.worstWeek).toBeNull();
    expect(highlights.averagePointsPerGame).toBe(0);
  });
});

describe('computeStreak', () => {
  it('finds the longest run, not the first or last', () => {
    const streak = computeStreak(
      ['W', 'W', 'L', 'W', 'W', 'W', 'L', 'W'],
      result => result === 'W',
    );

    expect(streak).toEqual({ length: 3, startIndex: 3, endIndex: 5 });
  });

  it('handles a run that reaches the end', () => {
    const streak = computeStreak(['L', 'W', 'W'], r => r === 'W');

    expect(streak).toEqual({ length: 2, startIndex: 1, endIndex: 2 });
  });

  it('returns null when nothing matches', () => {
    expect(computeStreak(['L', 'L'], r => r === 'W')).toBeNull();
  });

  it('returns null for an empty list', () => {
    expect(computeStreak([], () => true)).toBeNull();
  });

  it('keeps the first of two equally long runs', () => {
    const streak = computeStreak(['W', 'W', 'L', 'W', 'W'], r => r === 'W');

    expect(streak).toMatchObject({ length: 2, startIndex: 0 });
  });
});

describe('aggregateCupStats', () => {
  const side = (userId: string | null, name = 'Member') => ({
    team: { userId, user: { discordName: name } },
  });

  it('counts games played for both sides and a win for the winner', () => {
    const stats = aggregateCupStats([
      {
        round: 'ROUND_OF_8',
        topTeam: side('u1'),
        bottomTeam: side('u2'),
        winningTeam: side('u1'),
      },
    ]);

    expect(stats.get('u1')).toMatchObject({ gamesPlayed: 1, gameWins: 1 });
    expect(stats.get('u2')).toMatchObject({ gamesPlayed: 1, gameWins: 0 });
  });

  // ROUND_OF_2 is the final: both sides reached it, and the winner is champion.
  it('counts the final as a finals appearance for both and a title for the winner', () => {
    const stats = aggregateCupStats([
      {
        round: 'ROUND_OF_2',
        topTeam: side('u1'),
        bottomTeam: side('u2'),
        winningTeam: side('u2'),
      },
    ]);

    expect(stats.get('u1')).toMatchObject({
      finalsAppearances: 1,
      championships: 0,
    });
    expect(stats.get('u2')).toMatchObject({
      finalsAppearances: 1,
      championships: 1,
    });
  });

  // A bye records the top seed as its winner so the bracket can advance them,
  // but it is not a game - counting it handed the top four seeds a free win.
  it('does not count a bye as a game or a win', () => {
    const stats = aggregateCupStats([
      {
        round: 'ROUND_OF_64',
        containsBye: true,
        topTeam: side('u1'),
        bottomTeam: null,
        winningTeam: side('u1'),
      },
    ]);

    expect(stats.get('u1')).toBeUndefined();
  });

  it('ignores sides with no member attached', () => {
    const stats = aggregateCupStats([
      {
        round: 'ROUND_OF_4',
        topTeam: side(null),
        bottomTeam: side('u2'),
        winningTeam: side('u2'),
      },
    ]);

    expect(stats.size).toBe(1);
  });
});

describe('aggregatePlayoffStats', () => {
  const side = (userId: string | null, name = 'Member') => ({
    userId,
    user: { discordName: name },
  });

  const playoffGame = (
    overrides: Partial<{
      bracket: 'WINNERS' | 'LOSERS';
      isTitleGame: boolean;
      countsTowardRecord: boolean;
      leagueId: string;
      topTeam: ReturnType<typeof side>;
      bottomTeam: ReturnType<typeof side>;
      winningTeam: ReturnType<typeof side> | null;
      losingTeam: ReturnType<typeof side> | null;
      advancingTeam: ReturnType<typeof side> | null;
      placement: number | null;
    }> = {},
  ) => ({
    bracket: overrides.bracket ?? ('WINNERS' as const),
    isTitleGame: overrides.isTitleGame ?? false,
    countsTowardRecord: overrides.countsTowardRecord ?? true,
    leagueId: overrides.leagueId ?? 'league-1',
    topTeam: overrides.topTeam ?? side('u1'),
    bottomTeam: overrides.bottomTeam ?? side('u2'),
    winningTeam:
      overrides.winningTeam === undefined ? side('u1') : overrides.winningTeam,
    losingTeam:
      overrides.losingTeam === undefined ? side('u2') : overrides.losingTeam,
    advancingTeam:
      overrides.advancingTeam === undefined
        ? side('u1')
        : overrides.advancingTeam,
    placement: overrides.placement ?? null,
  });

  it('records a win and a loss for a counting playoff game', () => {
    const stats = aggregatePlayoffStats([playoffGame()]);

    expect(stats.get('u1')).toMatchObject({ wins: 1, losses: 0 });
    expect(stats.get('u2')).toMatchObject({ wins: 0, losses: 1 });
  });

  // Winning the third-place game is not a playoff win.
  it('ignores results from games that do not count toward the record', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({ countsTowardRecord: false }),
    ]);

    expect(stats.get('u1')).toMatchObject({ wins: 0, losses: 0 });
    expect(stats.get('u2')).toMatchObject({ wins: 0, losses: 0 });
  });

  it('credits a championship to whoever advanced out of the final', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({ isTitleGame: true, bracket: 'WINNERS' }),
    ]);

    expect(stats.get('u1')).toMatchObject({ championships: 1, sackos: 0 });
  });

  // The whole point of the fix: in the sacko bracket you advance by scoring
  // least, so the sacko goes to the team that *lost* the final.
  it('gives the sacko to the advancing team, not the winner of the final', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({
        bracket: 'LOSERS',
        isTitleGame: true,
        winningTeam: side('u1'),
        advancingTeam: side('u2'),
      }),
    ]);

    expect(stats.get('u2')).toMatchObject({ sackos: 1, championships: 0 });
    expect(stats.get('u1')).toMatchObject({ sackos: 0 });
  });

  it('counts one playoff appearance per league however long the run', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({ leagueId: 'league-1' }),
      playoffGame({ leagueId: 'league-1' }),
      playoffGame({ leagueId: 'league-2' }),
    ]);

    expect(stats.get('u1')!.appearances).toBe(2);
  });

  // A sacko run is not a playoff berth, and its games are not playoff games.
  it('keeps the sacko bracket out of the playoff record entirely', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({ bracket: 'LOSERS', leagueId: 'league-1' }),
    ]);

    expect(stats.get('u1')).toMatchObject({
      appearances: 0,
      wins: 0,
      losses: 0,
      sackoAppearances: 1,
      sackoWins: 1,
    });
    expect(stats.get('u2')).toMatchObject({ sackoLosses: 1, losses: 0 });
  });

  it('tracks the sacko bracket record by who outscored whom', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({
        bracket: 'LOSERS',
        winningTeam: side('u2'),
        advancingTeam: side('u1'),
      }),
    ]);

    expect(stats.get('u2')).toMatchObject({ sackoWins: 1, sackoLosses: 0 });
    expect(stats.get('u1')).toMatchObject({ sackoWins: 0, sackoLosses: 1 });
  });

  it('ignores a game that has not been played yet', () => {
    const stats = aggregatePlayoffStats([
      playoffGame({ topTeam: side('u3'), bottomTeam: side('u4') }),
      playoffGame({ winningTeam: null, advancingTeam: null }),
    ]);

    expect(stats.get('u1')).toMatchObject({ wins: 0, losses: 0 });
  });

  // Sleeper serves a bracket seeded from the standings all season. Until a game
  // in it is decided, nobody is in the playoffs or the sacko bracket yet.
  it('ignores a bracket that has not started', () => {
    const projected = {
      winningTeam: null,
      losingTeam: null,
      advancingTeam: null,
    };
    const stats = aggregatePlayoffStats([
      playoffGame({ ...projected, bracket: 'WINNERS' }),
      playoffGame({
        ...projected,
        bracket: 'LOSERS',
        topTeam: side('u3'),
        bottomTeam: side('u4'),
      }),
    ]);

    expect(stats.size).toBe(0);
  });

  // The bracket is stored once the regular season ends, so mid-playoffs it has
  // undecided games next to decided ones.
  it('names no champion while the title game is undecided', () => {
    const stats = aggregatePlayoffStats([
      playoffGame(),
      playoffGame({
        isTitleGame: true,
        winningTeam: null,
        losingTeam: null,
        advancingTeam: null,
      }),
    ]);

    expect(stats.get('u1')).toMatchObject({
      championships: 0,
      wins: 1,
      losses: 0,
    });
    expect(stats.get('u2')).toMatchObject({ wins: 0, losses: 1 });
  });
});

describe('memberSinceYear', () => {
  it('dates a member from their first season, not their account', () => {
    // The bug this replaced: every profile said 2022 because that is when the
    // site first saw the Discord account, however far back the seasons went.
    expect(memberSinceYear([2018, 2019, 2025], 2022)).toBe(2018);
  });

  it('dates a backfilled member from their first season too', () => {
    expect(memberSinceYear([2018, 2019], 2024)).toBe(2018);
  });

  it('takes the earliest year across contests', () => {
    expect(memberSinceYear([2023, 2021, 2024], 2022)).toBe(2021);
  });

  it('ignores contests the member has never played', () => {
    expect(memberSinceYear([2023, null, undefined], 2022)).toBe(2022);
  });

  it('falls back to the account year when nothing has been played', () => {
    expect(memberSinceYear([], 2026)).toBe(2026);
  });

  it('keeps the account year when it predates every season played', () => {
    expect(memberSinceYear([2025], 2024)).toBe(2024);
  });
});

describe('aggregatePlayoffSeasons', () => {
  const side = (userId: string) => ({
    userId,
    user: { discordName: userId },
  });

  /**
   * The real 2020 Admiral losers bracket, run through `classifyBracket` so the
   * season lines are built from the same shape the sync stores. Rosters are
   * mapped to members of the same name, so roster 9 is 'u9'.
   */
  const admiralSackoGames = () => {
    const entries = JSON.parse(
      fs.readFileSync(
        'test/fixtures/sleeper/losers-bracket-2020-admiral.json',
        'utf8',
      ),
    );

    return classifyBracket(entries, 'LOSERS').games.map(game => ({
      bracket: 'LOSERS' as const,
      leagueId: 'admiral-2020',
      isTitleGame: game.isTitleGame,
      countsTowardRecord: game.countsTowardRecord,
      placement: game.placement,
      topTeam: game.topRosterId ? side(`u${game.topRosterId}`) : null,
      bottomTeam: game.bottomRosterId ? side(`u${game.bottomRosterId}`) : null,
      winningTeam: game.winningRosterId
        ? side(`u${game.winningRosterId}`)
        : null,
      losingTeam: game.losingRosterId ? side(`u${game.losingRosterId}`) : null,
      advancingTeam: game.advancingRosterId
        ? side(`u${game.advancingRosterId}`)
        : null,
    }));
  };

  const admiral = () =>
    aggregatePlayoffSeasons(
      admiralSackoGames(),
      new Map([['admiral-2020', 12]]),
    );

  it('seats every team in the sacko bracket exactly once', () => {
    const seasons = admiral();
    const places = new Map(
      [...seasons].map(([userId, leagues]) => [
        userId,
        leagues.get('admiral-2020')!.place,
      ]),
    );

    expect(Object.fromEntries(places)).toEqual({
      u4: 7,
      u2: 8,
      u12: 9,
      u10: 10,
      u11: 11,
      u9: 12,
    });
  });

  it('names the bottom two rather than numbering them', () => {
    const seasons = admiral();

    expect(seasons.get('u9')!.get('admiral-2020')!.finish).toBe('Sacko');
    expect(seasons.get('u11')!.get('admiral-2020')!.finish).toBe(
      'Sacko finalist',
    );
    expect(seasons.get('u12')!.get('admiral-2020')!.finish).toBe('9th');
  });

  // Roster 9 was outscored in all three games on the road to last place.
  it('scores the bracket record by who outscored whom', () => {
    const line = admiral().get('u9')!.get('admiral-2020')!;

    expect(line).toMatchObject({ bracket: 'LOSERS', wins: 0, losses: 3 });
  });

  it('leaves the place unset while a bracket is still being played', () => {
    const seasons = aggregatePlayoffSeasons(
      [
        {
          bracket: 'WINNERS',
          leagueId: 'league-1',
          isTitleGame: false,
          countsTowardRecord: true,
          placement: null,
          topTeam: side('u1'),
          bottomTeam: side('u2'),
          winningTeam: side('u1'),
          losingTeam: side('u2'),
          advancingTeam: side('u1'),
        },
      ],
      new Map([['league-1', 12]]),
    );

    expect(seasons.get('u1')!.get('league-1')).toMatchObject({
      wins: 1,
      place: null,
      finish: null,
    });
  });

  it('gives no season line for a bracket that has not started', () => {
    const seasons = aggregatePlayoffSeasons(
      [
        {
          bracket: 'LOSERS',
          leagueId: 'league-1',
          isTitleGame: false,
          countsTowardRecord: true,
          placement: null,
          topTeam: side('u1'),
          bottomTeam: side('u2'),
          winningTeam: null,
          losingTeam: null,
          advancingTeam: null,
        },
      ],
      new Map([['league-1', 12]]),
    );

    expect(seasons.size).toBe(0);
  });

  // A league whose team count we do not know cannot be seated, but its record
  // is still real.
  it('still counts the record for a league of unknown size', () => {
    const seasons = aggregatePlayoffSeasons(admiralSackoGames(), new Map());

    expect(seasons.get('u9')!.get('admiral-2020')).toMatchObject({
      losses: 3,
      place: null,
    });
  });
});
