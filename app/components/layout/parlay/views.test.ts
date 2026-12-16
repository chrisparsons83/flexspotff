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
});
