import { POSTSEASON_2025 } from './__fixtures__/postseason-2025';
import {
  BOARD,
  eventId,
  roundBoard,
  scoresAt,
} from './__fixtures__/postseason-board';
import { linesForGames } from './lines';
import { oddsApiEventOdds } from './markets';
import { describe, expect, it } from 'vitest';
import { weekLabel } from '~/libs/parlay/standings';
import { toSleeperWeek } from '~/utils/nfl-weeks';

/**
 * The recording the postseason replay runs on, checked so a re-recording that
 * comes back short fails here first, with a plain reason.
 */
const TEAMS: Record<string, string> = {
  BUF: 'Buffalo Bills',
  CAR: 'Carolina Panthers',
  CHI: 'Chicago Bears',
  DEN: 'Denver Broncos',
  GB: 'Green Bay Packers',
  HOU: 'Houston Texans',
  JAX: 'Jacksonville Jaguars',
  LAC: 'Los Angeles Chargers',
  LAR: 'Los Angeles Rams',
  NE: 'New England Patriots',
  PHI: 'Philadelphia Eagles',
  PIT: 'Pittsburgh Steelers',
  SEA: 'Seattle Seahawks',
  SF: 'San Francisco 49ers',
};
const teamName = (abbreviation: string) => TEAMS[abbreviation];
const played = (round: (typeof POSTSEASON_2025)[number]) =>
  round.scores.filter(game => game.status === 'complete');

describe('the recorded 2025 postseason', () => {
  it('is four rounds, numbered as our weeks 19 to 22', () => {
    expect(
      POSTSEASON_2025.map(round => [round.week, round.name, round.sleeperWeek]),
    ).toEqual([
      [19, 'Wild Card', 1],
      [20, 'Divisional', 2],
      [21, 'Conference', 3],
      [22, 'Super Bowl', 4],
    ]);
    for (const round of POSTSEASON_2025) {
      expect(weekLabel(round.week)).toBe(round.name);
      expect(toSleeperWeek(round.week)).toEqual({
        seasonType: 'post',
        week: round.sleeperWeek,
      });
    }
  });

  it('has every game played, with a final score, and one placeholder a round', () => {
    expect(POSTSEASON_2025.map(round => played(round).length)).toEqual([
      6, 4, 2, 1,
    ]);
    for (const round of POSTSEASON_2025) {
      for (const game of played(round)) {
        expect(game.metadata.home_score).not.toBeNull();
        expect(game.metadata.away_score).not.toBeNull();
        expect(teamName(game.metadata.home_team)).toBeDefined();
        expect(teamName(game.metadata.away_team)).toBeDefined();
      }
      const placeholders = round.scores.filter(
        game => game.status !== 'complete',
      );
      expect(placeholders).toHaveLength(1);
      expect(placeholders[0].status).toBe('canceled');
    }
  });

  it('has exactly one first touchdown scorer in every game', () => {
    for (const round of POSTSEASON_2025) {
      for (const game of played(round)) {
        const scorers = round.players.filter(
          player =>
            player.gameId === game.game_id &&
            round.stats[player.sleeperId].first_td,
        );
        expect(scorers, `${round.name} ${game.game_id}`).toHaveLength(1);
      }
    }
  });

  it('has both quarterbacks of every game, with their passing yards', () => {
    for (const round of POSTSEASON_2025) {
      for (const game of played(round)) {
        const quarterbacks = round.players.filter(
          player => player.gameId === game.game_id && player.position === 'QB',
        );
        expect(quarterbacks.map(player => player.team).sort()).toEqual(
          [game.metadata.away_team, game.metadata.home_team].sort(),
        );
        for (const qb of quarterbacks) {
          expect(round.stats[qb.sleeperId].pass_yd).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps the cases the replay leans on', () => {
    const [wildCard, divisional, , superBowl] = POSTSEASON_2025;
    const stat = (round: (typeof POSTSEASON_2025)[number], name: string) => {
      const player = round.players.find(player => player.fullName === name);
      return player && round.stats[player.sleeperId];
    };
    // A half sack, for a push on a 1.5 line.
    expect(stat(wildCard, 'Sheldon Rankins')?.idp_sack).toBe(1.5);
    // A kick return touchdown, which Sleeper files as st_td.
    expect(stat(divisional, 'Rashid Shaheed')).toMatchObject({
      st_td: 1,
      anytime_tds: 1,
      first_td: 1,
    });
    // A "Jr." name, which The Odds API writes without the full stop.
    expect(stat(wildCard, 'Brian Thomas Jr.')?.first_td).toBe(1);
    expect(stat(superBowl, 'Derick Hall')?.idp_sack).toBe(2);
  });
});

describe('the made-up board for it', () => {
  it('prices every played game, and only those', () => {
    for (const round of POSTSEASON_2025) {
      const board = roundBoard(round, teamName);
      expect(board.events.map(event => event.id).sort()).toEqual(
        played(round)
          .map(game => eventId(game.game_id))
          .sort(),
      );
      for (const odds of [...board.gameOdds, ...Object.values(board.props)]) {
        expect(() => oddsApiEventOdds.parse(odds)).not.toThrow();
      }
    }
  });

  it('turns into lines tied to the right game and player', () => {
    const [wildCard] = POSTSEASON_2025;
    const board = roundBoard(wildCard, teamName);
    const teamIds = Object.keys(TEAMS);
    const games = played(wildCard).map(game => ({
      id: game.game_id,
      gameStartTime: new Date(game.metadata.date_time),
      homeTeamId: game.metadata.home_team,
      awayTeamId: game.metadata.away_team,
      homeTeam: {
        name: teamName(game.metadata.home_team),
        sleeperId: game.metadata.home_team,
      },
      awayTeam: {
        name: teamName(game.metadata.away_team),
        sleeperId: game.metadata.away_team,
      },
    }));
    const players = wildCard.players
      .filter(player => teamIds.includes(player.team))
      .map(player => ({
        id: player.sleeperId,
        fullName: player.fullName,
        currentNFLTeamId: player.team,
      }));
    const events = board.gameOdds.map(odds => ({
      ...odds,
      bookmakers: [
        {
          ...odds.bookmakers[0],
          markets: [
            ...odds.bookmakers[0].markets,
            ...board.props[odds.id].bookmakers[0].markets,
          ],
        },
      ],
    }));

    const { lines } = linesForGames(events, games, players);

    // Three game lines of two sides each, in every game.
    expect(lines.filter(line => line.playerName === null)).toHaveLength(6 * 6);
    const spreads = lines.filter(line => line.market === 'spreads');
    expect(new Set(spreads.map(line => Math.abs(line.point!)))).toEqual(
      new Set([BOARD.spread]),
    );
    // "Brian Thomas Jr" from the book is matched to Brian Thomas Jr.
    const thomas = lines.find(
      line =>
        line.market === 'player_1st_td' &&
        line.playerName === 'Brian Thomas Jr',
    );
    expect(thomas).toMatchObject({
      playerId: expect.any(String),
      playerTeam: 'Jacksonville Jaguars',
    });
  });

  it('shows Sleeper’s schedule as it stood: no score before kickoff', () => {
    const [wildCard] = POSTSEASON_2025;
    const before = scoresAt(wildCard, new Date('2026-01-01T00:00:00Z'));
    const after = scoresAt(wildCard, new Date('2026-02-01T00:00:00Z'));

    expect(
      before.scores.filter(game => game.status === 'pre_game'),
    ).toHaveLength(6);
    expect(before.scores.every(game => game.metadata.home_score === null)).toBe(
      true,
    );
    expect(after.scores).toEqual(wildCard.scores);
  });
});
