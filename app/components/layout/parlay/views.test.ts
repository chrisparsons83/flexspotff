import { gamesView, type StoredLine } from './views';
import { describe, expect, it } from 'vitest';

const team = (name: string, sleeperId: string) => ({
  name,
  mascot: name.split(' ').pop()!,
  sleeperId,
});
const nflGame = {
  id: 'game-BUF',
  gameStartTime: new Date('2026-12-20T01:20:00Z'),
  homeTeam: team('Buffalo Bills', 'BUF'),
  awayTeam: team('Chicago Bears', 'CHI'),
};
const line = (
  id: string,
  market: string,
  selection: string,
  point: number | null,
  group: string,
): StoredLine => ({
  id,
  nflGameId: nflGame.id,
  oddsApiEventId: 'event',
  market,
  selection,
  playerName: null,
  playerTeam: null,
  point,
  priceAmerican: -110,
  group,
  groupLabel: group,
  label: id,
  result: 'PENDING',
  nflGame,
});

describe('gamesView', () => {
  it('puts the away team before home and Over before Under, whatever order DraftKings sent', () => {
    const [game] = gamesView([
      line('home-ml', 'h2h', 'Buffalo Bills', null, 'ml'),
      line('away-ml', 'h2h', 'Chicago Bears', null, 'ml'),
      line('under', 'totals', 'Under', 45.5, 'total'),
      line('over', 'totals', 'Over', 45.5, 'total'),
    ]);

    expect(game.lines.map(l => l.id)).toEqual([
      'away-ml',
      'home-ml',
      'over',
      'under',
    ]);
  });

  it('leaves No Touchdown off a board stored before it was filtered at fetch', () => {
    const [game] = gamesView([
      {
        ...line('kelce', 'player_1st_td', 'Yes', null, 'first'),
        playerName: 'Travis Kelce',
      },
      {
        ...line('none', 'player_1st_td', 'Yes', null, 'first'),
        playerName: 'No Touchdown',
      },
    ]);

    expect(game.lines.map(l => l.id)).toEqual(['kelce']);
  });

  it('leaves a D/ST to score first off a stored board, but keeps its anytime touchdown', () => {
    const dst = (id: string, market: string) => ({
      ...line(id, market, 'Yes', null, id),
      playerName: 'Buffalo Bills D/ST',
    });
    const [game] = gamesView([
      dst('first', 'player_1st_td'),
      dst('anytime', 'player_anytime_td'),
    ]);

    expect(game.lines.map(l => l.id)).toEqual(['anytime']);
  });

  it('runs a ladder from its lowest number up', () => {
    const [game] = gamesView([
      line('90', 'player_reception_yds_alternate', 'Over', 89.5, 'yds'),
      line('60', 'player_reception_yds_alternate', 'Over', 59.5, 'yds'),
      line('75', 'player_reception_yds_alternate', 'Over', 74.5, 'yds'),
    ]);

    expect(game.lines.map(l => l.id)).toEqual(['60', '75', '90']);
  });

  describe('the order of the prop tabs', () => {
    /** One Over line for a player, as the database returns them: by group. */
    const prop = (
      player: string,
      market: string,
      stat: string,
      point = 10.5,
    ): StoredLine => ({
      ...line(
        `${player} ${stat}`,
        market,
        'Over',
        point,
        `e:${stat}:${player}`,
      ),
      playerName: player,
    });
    const order = (lines: StoredLine[]) =>
      gamesView(lines)[0].lines.map(l => l.id);

    it('lists Passing as yards, then touchdowns, then interceptions, highest line first', () => {
      expect(
        order([
          prop('Allen', 'player_pass_interceptions', 'pass_int', 0.5),
          prop('Allen', 'player_pass_tds', 'pass_tds', 1.5),
          prop('Allen', 'player_pass_yds', 'pass_yds', 224.5),
          prop('Williams', 'player_pass_tds', 'pass_tds', 1.5),
          prop('Williams', 'player_pass_yds', 'pass_yds', 249.5),
        ]),
      ).toEqual([
        'Williams pass_yds',
        'Allen pass_yds',
        'Allen pass_tds',
        'Williams pass_tds',
        'Allen pass_int',
      ]);
    });

    it('lists Receiving as yards then receptions, highest line first whatever the position', () => {
      expect(
        order([
          prop('Cook', 'player_receptions', 'receptions', 2.5),
          prop('Cook', 'player_reception_yds', 'rec_yds', 18.5),
          prop('Kincaid', 'player_receptions', 'receptions', 4.5),
          prop('Kincaid', 'player_reception_yds', 'rec_yds', 52.5),
          prop('Moore', 'player_receptions', 'receptions', 5.5),
          prop('Moore', 'player_reception_yds', 'rec_yds', 62.5),
          prop('Odunze', 'player_reception_yds', 'rec_yds', 48.5),
        ]),
      ).toEqual([
        'Moore rec_yds',
        'Kincaid rec_yds',
        'Odunze rec_yds',
        'Cook rec_yds',
        'Moore receptions',
        'Kincaid receptions',
        'Cook receptions',
      ]);
    });

    it('lists Rushing and Rush + Rec by line alone, highest first', () => {
      expect(
        order([
          prop('Allen', 'player_rush_yds', 'rush_yds', 34.5),
          prop('Cook', 'player_rush_yds', 'rush_yds', 64.5),
          prop('Moore', 'player_rush_yds', 'rush_yds', 4.5),
          prop('Cook', 'player_rush_reception_yds', 'rush_rec_yds', 82.5),
          prop('Moore', 'player_rush_reception_yds', 'rush_rec_yds', 66.5),
          prop('Swift', 'player_rush_reception_yds', 'rush_rec_yds', 91.5),
        ]),
      ).toEqual([
        'Cook rush_yds',
        'Allen rush_yds',
        'Moore rush_yds',
        'Swift rush_rec_yds',
        'Cook rush_rec_yds',
        'Moore rush_rec_yds',
      ]);
    });

    it('sorts a bet by its main line, with its alternates kept with it', () => {
      const alt = (player: string, point: number) => ({
        ...prop(player, 'player_rush_yds_alternate', 'rush_yds', point),
        id: `${player} ${point}+`,
      });
      const lines = gamesView([
        prop('Cook', 'player_rush_yds', 'rush_yds', 54.5),
        alt('Cook', 99.5),
        alt('Cook', 39.5),
        prop('Swift', 'player_rush_yds', 'rush_yds', 71.5),
        alt('Swift', 24.5),
      ])[0].lines;

      // Swift's 71.5 leads Cook's 54.5, though Cook has the 99.5 alternate,
      // and each player's lines stay in one run.
      expect(lines.map(l => l.playerName)).toEqual([
        'Swift',
        'Swift',
        'Cook',
        'Cook',
        'Cook',
      ]);
    });
  });
});
