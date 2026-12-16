import fixture from './__fixtures__/draftkings-week6.json';
import { WEEK6_EVENTS, week6Abbreviation } from './__fixtures__/week6';
import {
  matchEventToGame,
  oddsApiEventOdds,
  offeredLines,
  playerNameKey,
} from './markets';
import { describe, expect, it } from 'vitest';

const abbreviation = week6Abbreviation;

const DAL = '259b5df9aa0d10257f56de78523495e0';
const MIA = 'c4647ca1201e6768501877267ca8251b';

const event = (id: string) => WEEK6_EVENTS.find(e => e.id === id)!;

const dallas = offeredLines(event(DAL), abbreviation);
const find = (label: string, groupLabel: string) =>
  dallas.find(l => l.label === label && l.groupLabel === groupLabel);

describe('offeredLines', () => {
  it('labels game lines the way the board shows them', () => {
    expect(dallas.filter(l => l.category === 'game').map(l => l.label)).toEqual(
      ['DAL', 'TB', 'DAL -8.5', 'TB +8.5', 'Over 47.5', 'Under 47.5'],
    );
    expect(find('DAL -8.5', 'Spread')).toMatchObject({
      selection: 'Dallas Cowboys',
      point: -8.5,
      priceAmerican: -112,
      group: `${DAL}:spreads`,
    });
  });

  it('puts a main prop and its alternates in one group', () => {
    const main = find('Over 80.5', 'CeeDee Lamb Receiving Yards');
    const alternate = find('100+', 'CeeDee Lamb Receiving Yards');
    expect(main?.priceAmerican).toBe(-114);
    expect(alternate?.priceAmerican).toBe(179);
    expect(alternate?.group).toBe(main?.group);
  });

  it('drops an alternate that repeats the main line', () => {
    const lamb = dallas.filter(
      l => l.groupLabel === 'CeeDee Lamb Receiving Yards' && l.point === 80.5,
    );
    expect(lamb.map(l => [l.market, l.selection])).toEqual([
      ['player_reception_yds', 'Over'],
      ['player_reception_yds', 'Under'],
    ]);
  });

  it('treats anytime and 2+ touchdowns as one bet', () => {
    const anytime = find('Anytime TD', 'Javonte Williams Touchdowns');
    const twoPlus = find('2+ TDs', 'Javonte Williams Touchdowns');
    expect(anytime?.priceAmerican).toBe(-230);
    expect(twoPlus?.priceAmerican).toBe(245);
    expect(twoPlus?.group).toBe(anytime?.group);
  });

  it('makes the first scorer one bet for the whole game', () => {
    const first = dallas.filter(l => l.market === 'player_1st_td');
    expect(new Set(first.map(l => l.group))).toEqual(
      new Set([`${DAL}:first_td`]),
    );
    // "No Touchdown" is not a player, so nothing could settle it.
    expect(first.map(l => l.label)).not.toContain('No Touchdown');
    expect(first.length).toBeGreaterThan(0);
    // Nor a D/ST to score first, though its anytime touchdown stays.
    expect(first.some(l => l.playerName?.endsWith(' D/ST'))).toBe(false);
    expect(
      dallas.some(
        l =>
          l.market === 'player_anytime_td' &&
          l.playerName === 'Dallas Cowboys D/ST',
      ),
    ).toBe(true);
  });

  it('never offers the same bet twice', () => {
    const keys = dallas.map(
      l => `${l.group}|${l.playerName}|${l.selection}|${l.point}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('offers what a thin game has', () => {
    const miami = offeredLines(event(MIA), abbreviation);
    expect(miami.map(l => l.label)).toEqual([
      'CIN',
      'MIA',
      'CIN -7',
      'MIA +7',
      'Over 42.5',
      'Under 42.5',
      'Anytime TD',
      'Anytime TD',
    ]);
  });

  it('ignores other bookmakers and unknown markets', () => {
    const odds = event(MIA);
    expect(
      offeredLines(
        {
          ...odds,
          bookmakers: [
            { ...odds.bookmakers[0], key: 'fanduel' },
            {
              ...odds.bookmakers[0],
              markets: [
                { key: 'h2h_q1', outcomes: [{ name: 'X', price: 100 }] },
              ],
            },
          ],
        },
        abbreviation,
      ),
    ).toEqual([]);
  });
});

describe('matchEventToGame', () => {
  const game = (home: string, away: string, start: string) => ({
    homeTeam: { name: home },
    awayTeam: { name: away },
    gameStartTime: new Date(start),
  });

  it('finds the game by its teams and kickoff', () => {
    const games = [
      game('Dallas Cowboys', 'Tampa Bay Buccaneers', '2026-10-09T00:15:00Z'),
      game('Miami Dolphins', 'Cincinnati Bengals', '2026-10-11T17:00:00Z'),
    ];
    expect(matchEventToGame(fixture.events[1], games)).toBe(games[1]);
  });

  it('does not match the same teams in another week', () => {
    expect(
      matchEventToGame(fixture.events[0], [
        game('Dallas Cowboys', 'Tampa Bay Buccaneers', '2026-12-20T18:00:00Z'),
      ]),
    ).toBeUndefined();
  });
});

describe('player names', () => {
  it('matches across suffixes, initials and apostrophes', () => {
    expect(playerNameKey('Brian Thomas Jr')).toBe(
      playerNameKey('Brian Thomas'),
    );
    expect(playerNameKey('A.J. Barner')).toBe(playerNameKey('AJ Barner'));
    expect(playerNameKey('Ted Hurst III')).toBe('ted hurst');
    expect(playerNameKey("D'Andre Swift")).toBe('dandre swift');
  });
});

describe('oddsApiEventOdds', () => {
  it('reads a game’s props, which carry no bookmaker last_update', () => {
    const props = {
      id: 'event-1',
      commence_time: '2026-12-18T01:15:00Z',
      home_team: 'Los Angeles Chargers',
      away_team: 'San Francisco 49ers',
      bookmakers: [
        {
          key: 'draftkings',
          markets: [
            {
              key: 'player_anytime_td',
              last_update: '2026-12-16T02:00:00Z',
              outcomes: [
                { name: 'Yes', description: 'George Kittle', price: 115 },
              ],
            },
          ],
        },
      ],
    };
    expect(oddsApiEventOdds.parse(props).bookmakers[0].markets[0].key).toBe(
      'player_anytime_td',
    );
  });
});

describe('which props are one bet', () => {
  const lines = offeredLines(
    {
      id: 'event-1',
      commence_time: '2026-12-18T01:15:00Z',
      home_team: 'Philadelphia Eagles',
      away_team: 'Dallas Cowboys',
      bookmakers: [
        {
          key: 'draftkings',
          markets: [
            ['player_receptions', 'Over', 5.5],
            ['player_reception_yds', 'Over', 64.5],
            ['player_reception_yds_alternate', 'Over', 79.5],
          ].map(([key, name, point]) => ({
            key: key as string,
            outcomes: [
              {
                name: name as string,
                description: 'CeeDee Lamb',
                price: -110,
                point: point as number,
              },
            ],
          })),
        },
      ],
    },
    () => 'DAL',
  );
  const groupOf = (market: string) =>
    lines.find(line => line.market === market)!.group;

  it('lets a receiver’s receptions go with his yards', () => {
    expect(groupOf('player_receptions')).not.toBe(
      groupOf('player_reception_yds'),
    );
  });

  it('keeps his yards and alternate yards to one leg', () => {
    expect(groupOf('player_reception_yds_alternate')).toBe(
      groupOf('player_reception_yds'),
    );
  });
});
