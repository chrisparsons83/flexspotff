import { WEEK6_EVENTS, WEEK6_NFL_GAMES } from './__fixtures__/week6';
import { diffLines, gamesWithLines, lineKey, linesForGames } from './lines';
import type { ParlayLineInput } from './lines';
import { describe, expect, it } from 'vitest';

const [dallas, miami] = WEEK6_NFL_GAMES;
const lamb = {
  id: 'player-lamb',
  fullName: 'CeeDee Lamb',
  currentNFLTeamId: dallas.homeTeamId,
};

const line = (over: Partial<ParlayLineInput> = {}): ParlayLineInput => ({
  nflGameId: dallas.id,
  oddsApiEventId: 'event',
  bookmaker: 'draftkings',
  market: 'spreads',
  selection: 'Dallas Cowboys',
  playerName: null,
  playerId: null,
  playerTeam: null,
  point: -8.5,
  priceAmerican: -110,
  group: 'event:spread',
  groupLabel: 'Spread',
  label: 'DAL -8.5',
  ...over,
});

describe('linesForGames', () => {
  const { lines, eventGames } = linesForGames(WEEK6_EVENTS, WEEK6_NFL_GAMES, [
    lamb,
  ]);

  it('ties every line to its stored NFL game', () => {
    expect(eventGames.size).toBe(4);
    expect(new Set(lines.map(l => l.nflGameId))).toEqual(
      new Set(WEEK6_NFL_GAMES.map(game => game.id)),
    );
    expect(lines.every(l => l.bookmaker === 'draftkings')).toBe(true);
  });

  it('labels game lines with the stored abbreviations', () => {
    const spread = lines.find(
      l => l.nflGameId === dallas.id && l.market === 'spreads',
    );
    expect(spread?.label).toMatch(/^(DAL|TB) [+-]/);
  });

  it('links a prop to the one player on either team with that name', () => {
    const lambLines = lines.filter(l => l.playerName === 'CeeDee Lamb');
    expect(lambLines.length).toBeGreaterThan(0);
    expect(lambLines.every(l => l.playerId === 'player-lamb')).toBe(true);
    // His team is stored with the line, for same-game pricing.
    expect(lambLines.every(l => l.playerTeam === 'Dallas Cowboys')).toBe(true);
    // Nobody else is in the player list, so their props wait for an admin.
    expect(
      lines.some(
        l => l.playerName && l.playerName !== 'CeeDee Lamb' && l.playerId,
      ),
    ).toBe(false);
  });

  it('will not guess between two players with the same name', () => {
    const twin = { ...lamb, id: 'player-lamb-2' };
    const result = linesForGames(WEEK6_EVENTS, WEEK6_NFL_GAMES, [lamb, twin]);
    expect(
      result.lines.filter(l => l.playerName === 'CeeDee Lamb' && l.playerId),
    ).toEqual([]);
  });

  it('drops an event no stored game matches', () => {
    const result = linesForGames(WEEK6_EVENTS, [miami], []);
    expect(new Set(result.lines.map(l => l.nflGameId))).toEqual(
      new Set([miami.id]),
    );
  });
});

describe('diffLines', () => {
  const stored = (over: Partial<ParlayLineInput> = {}, id = 'stored') => ({
    ...line(over),
    id,
  });
  const fullScope = { gameLines: [dallas.id], props: [dallas.id] };

  it('keeps a line still offered at the same price', () => {
    expect(diffLines([stored()], [line()], fullScope)).toEqual({
      withdraw: [],
      reprice: [],
      create: [],
    });
  });

  it('re-prices a moved line in place, so parlays on it move too', () => {
    const moved = line({ priceAmerican: -115 });
    expect(diffLines([stored()], [moved], fullScope)).toEqual({
      withdraw: [],
      reprice: [{ id: 'stored', priceAmerican: -115 }],
      create: [],
    });
  });

  it('leaves a moved price alone on a game the fetch did not cover', () => {
    const moved = line({ priceAmerican: -115 });
    expect(
      diffLines([stored()], [moved], { gameLines: [], props: [] }),
    ).toEqual({ withdraw: [], reprice: [], create: [] });
  });

  it('withdraws a line the fetch covered but no longer offers', () => {
    expect(diffLines([stored()], [], fullScope).withdraw).toEqual(['stored']);
  });

  it('leaves alone lines outside what the fetch covered', () => {
    // Only game lines were fetched: a stored prop must survive untouched.
    const prop = stored(
      { market: 'player_reception_yds', playerName: 'CeeDee Lamb' },
      'prop',
    );
    expect(
      diffLines([prop], [], { gameLines: [dallas.id], props: [] }),
    ).toEqual({ withdraw: [], reprice: [], create: [] });
  });

  it('adds lines on a game it had none for', () => {
    const fresh = line({ nflGameId: miami.id });
    expect(
      diffLines([stored()], [line(), fresh], {
        gameLines: [dallas.id, miami.id],
        props: [],
      }).create,
    ).toEqual([fresh]);
  });

  it('keys a line on its bet, not its price', () => {
    expect(lineKey(line())).toBe(lineKey(line({ priceAmerican: +150 })));
    expect(lineKey(line())).not.toBe(lineKey(line({ point: -9.5 })));
  });
});

describe('gamesWithLines', () => {
  it('tells game lines and props apart, by game', () => {
    const coverage = gamesWithLines([
      { nflGameId: dallas.id, market: 'spreads' },
      { nflGameId: dallas.id, market: 'player_anytime_td' },
      { nflGameId: miami.id, market: 'h2h' },
    ]);
    expect([...coverage.gameLines].sort()).toEqual(
      [dallas.id, miami.id].sort(),
    );
    expect([...coverage.props]).toEqual([dallas.id]);
  });
});
