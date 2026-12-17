import {
  MAX_LEGS,
  isLocked,
  locksAt,
  parlaysForWeek,
  sameParlay,
  saveProblem,
  slipProblem,
  toggleLine,
  type SlipLine,
} from './slip';
import { describe, expect, it } from 'vitest';

const sunday = new Date('2027-01-10T18:00:00Z');
const monday = new Date('2027-01-12T01:15:00Z');

const line = (id: string, group: string, kickoff = sunday): SlipLine => ({
  id,
  group,
  priceAmerican: -110,
  kickoff,
});

describe('toggleLine', () => {
  it('adds a line and takes it off again', () => {
    const added = toggleLine([], line('a', 'g1-spread'));
    expect(added.map(leg => leg.id)).toEqual(['a']);
    expect(toggleLine(added, line('a', 'g1-spread'))).toEqual([]);
  });

  it('swaps in the other side of a bet already on the slip', () => {
    const legs = [line('home', 'g1-spread'), line('over', 'g1-total')];
    expect(
      toggleLine(legs, line('away', 'g1-spread')).map(leg => leg.id),
    ).toEqual(['over', 'away']);
  });

  it('leaves a full slip as it was', () => {
    const full = Array.from({ length: MAX_LEGS }, (_, i) =>
      line(`l${i}`, `g${i}`),
    );
    expect(toggleLine(full, line('extra', 'other'))).toBe(full);
  });
});

describe('locking', () => {
  it('locks at the earliest kickoff on the parlay', () => {
    const legs = [line('a', 'g1', monday), line('b', 'g2', sunday)];
    expect(locksAt(legs)).toEqual(sunday);
    expect(isLocked(legs, new Date('2027-01-10T17:59:00Z'))).toBe(false);
    expect(isLocked(legs, sunday)).toBe(true);
  });

  it('never locks an empty slip', () => {
    expect(locksAt([])).toBeNull();
    expect(isLocked([], monday)).toBe(false);
  });
});

describe('slipProblem', () => {
  const before = new Date('2027-01-09T12:00:00Z');

  it('asks for a third leg', () => {
    expect(slipProblem([line('a', 'g1'), line('b', 'g2')], before)).toBe(
      'Add at least 3 legs.',
    );
  });

  it('refuses a leg whose game has kicked off', () => {
    expect(
      slipProblem([line('a', 'g1'), line('b', 'g2', before)], before),
    ).toMatch(/kicked off/);
  });

  it('refuses a player’s Anytime TD on top of his First TD', () => {
    const scorer = (id: string, market: string, playerName: string) => ({
      ...line(id, `${id}-group`),
      market,
      playerName,
    });
    expect(
      slipProblem(
        [
          scorer('first', 'player_1st_td', 'Cade Otton'),
          scorer('anytime', 'player_anytime_td', 'Cade Otton'),
          line('c', 'g3'),
        ],
        before,
      ),
    ).toMatch(/first touchdown scorer/);
    // Another player's Anytime TD is a fair bet.
    expect(
      slipProblem(
        [
          scorer('first', 'player_1st_td', 'Cade Otton'),
          scorer('anytime', 'player_anytime_td', 'Mike Evans'),
          line('c', 'g3'),
        ],
        before,
      ),
    ).toBeNull();
  });

  it('passes a parlay ready to save', () => {
    expect(
      slipProblem([line('a', 'g1'), line('b', 'g2'), line('c', 'g3')], before),
    ).toBeNull();
  });

  it('refuses one team giving points with the other team winning outright', () => {
    const team = (
      id: string,
      market: string,
      selection: string,
      point: number | null = null,
    ) => ({
      ...line(id, `${id}-group`),
      gameId: 'game-1',
      market,
      selection,
      point,
    });
    const withOthers = (...legs: ReturnType<typeof team>[]) =>
      slipProblem([...legs, line('c', 'g3')], before);
    const contradiction =
      'Those legs cannot both win: one team giving points and the other team winning outright.';

    expect(
      withOthers(
        team('ml', 'h2h', 'Dallas Cowboys'),
        team('spread', 'spreads', 'Tampa Bay Buccaneers', -3.5),
      ),
    ).toBe(contradiction);
    // A pick'em is the same as a moneyline.
    expect(
      withOthers(
        team('spread', 'spreads', 'Tampa Bay Buccaneers', 0),
        team('ml', 'h2h', 'Dallas Cowboys'),
      ),
    ).toBe(contradiction);
    // Taking the points with the favourite's moneyline can both win.
    expect(
      withOthers(
        team('ml', 'h2h', 'Dallas Cowboys'),
        team('spread', 'spreads', 'Tampa Bay Buccaneers', 3.5),
      ),
    ).toBeNull();
    // The same team twice is a same-game parlay, not a contradiction.
    expect(
      slipProblem(
        [
          team('ml', 'h2h', 'Dallas Cowboys'),
          team('spread', 'spreads', 'Dallas Cowboys'),
          line('c', 'g3'),
        ],
        before,
      ),
    ).toBeNull();
  });
});

describe('parlaysForWeek', () => {
  it('allows three parlays, and one in Super Bowl week', () => {
    expect(parlaysForWeek(6)).toBe(3);
    expect(parlaysForWeek(19)).toBe(3);
    expect(parlaysForWeek(22)).toBe(1);
  });
});

describe('saveProblem', () => {
  const before = new Date('2027-01-10T12:00:00Z');
  const offered = (id: string, group: string, isWithdrawn = false) => ({
    ...line(id, group),
    name: `Leg ${id}`,
    isWithdrawn,
  });

  it('saves a parlay the slip would', () => {
    expect(
      saveProblem(
        [offered('a', 'g1'), offered('b', 'g2'), offered('c', 'g3')],
        before,
      ),
    ).toBe(null);
  });

  it('names the leg whose price has moved since the page loaded', () => {
    expect(
      saveProblem([offered('a', 'g1', true), offered('b', 'g2')], before),
    ).toBe(
      'The price moved on Leg a. Take that leg off and add it again at the new price.',
    );
  });

  it('names every leg that moved', () => {
    expect(
      saveProblem(
        [
          offered('a', 'g1', true),
          offered('b', 'g2'),
          offered('c', 'g3', true),
          offered('d', 'g4', true),
        ],
        before,
      ),
    ).toBe(
      'The prices moved on Leg a, Leg c and Leg d. Take those legs off and add them again at the new prices.',
    );
  });

  it('refuses both sides of one bet, which the slip never sends', () => {
    expect(saveProblem([offered('a', 'g1'), offered('b', 'g1')], before)).toBe(
      'A parlay can hold only one side of each bet.',
    );
  });

  it('refuses more legs than the limit', () => {
    const legs = Array.from({ length: MAX_LEGS + 1 }, (_, i) =>
      offered(`l${i}`, `g${i}`),
    );
    expect(saveProblem(legs, before)).toContain(`at most ${MAX_LEGS}`);
  });

  it('refuses a leg whose game has kicked off', () => {
    expect(
      saveProblem([offered('a', 'g1'), offered('b', 'g2')], sunday),
    ).toContain('kicked off');
  });
});

describe('sameParlay', () => {
  const bet = (playerName: string | null, point: number | null = null) => ({
    nflGameId: 'game-1',
    market: playerName ? 'player_1st_td' : 'totals',
    selection: playerName ? 'Yes' : 'Over',
    playerName,
    point,
  });
  const over = bet(null, 47.5);
  const lamb = bet('CeeDee Lamb');
  const evans = bet('Mike Evans');
  const saved = (...bets: ReturnType<typeof bet>[]) => ({
    slot: 2,
    legs: bets.map(line => ({ line })),
  });

  it('finds the same bets in another order, at whatever price', () => {
    const repriced = { ...lamb, id: 'new-line', priceAmerican: 750 };
    expect(sameParlay([over, repriced], [saved(lamb, over)])?.slot).toBe(2);
  });

  it('lets one leg, point or first scorer make the difference', () => {
    const others = [saved(over, lamb)];
    expect(sameParlay([over, evans], others)).toBeUndefined();
    expect(sameParlay([bet(null, 48.5), lamb], others)).toBeUndefined();
    expect(sameParlay([over], others)).toBeUndefined();
    expect(sameParlay([over, lamb, evans], others)).toBeUndefined();
  });
});
