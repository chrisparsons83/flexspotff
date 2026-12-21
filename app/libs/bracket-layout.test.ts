import { layoutBracket } from './bracket-layout';
import { describe, expect, it } from 'vitest';

type Game = Parameters<typeof layoutBracket>[0][number];

const game = (
  matchupId: number,
  round: number,
  overrides: Partial<Game> = {},
): Game => ({
  matchupId,
  round,
  countsTowardRecord: true,
  topFromMatchupId: null,
  bottomFromMatchupId: null,
  ...overrides,
});

/** Two byes, two first-round games, two semifinals, a final, a 3rd-place game. */
const sixTeam: Game[] = [
  game(1, 1),
  game(2, 1),
  game(3, 2, { bottomFromMatchupId: 1 }),
  game(4, 2, { bottomFromMatchupId: 2 }),
  game(5, 3, { topFromMatchupId: 3, bottomFromMatchupId: 4 }),
  game(6, 3, { countsTowardRecord: false }),
];

describe('layoutBracket', () => {
  it('puts each round in its own column, in round order', () => {
    const { columns, positions } = layoutBracket(sixTeam);

    expect(columns).toEqual([1, 2, 3]);
    expect(positions.get(1)!.column).toBe(0);
    expect(positions.get(3)!.column).toBe(1);
    expect(positions.get(5)!.column).toBe(2);
  });

  it('runs a connector from each game to the game its winner plays next', () => {
    const { connectors } = layoutBracket(sixTeam);

    expect(connectors).toEqual(
      expect.arrayContaining([
        { from: 1, to: 3 },
        { from: 2, to: 4 },
        { from: 3, to: 5 },
        { from: 4, to: 5 },
      ]),
    );
    expect(connectors).toHaveLength(4);
  });

  it('centres a game between the two games feeding it', () => {
    const { positions } = layoutBracket(sixTeam);

    expect(positions.get(5)!.row).toBe(
      (positions.get(3)!.row + positions.get(4)!.row) / 2,
    );
  });

  it('lines a bye game up with the single game feeding it', () => {
    const { positions } = layoutBracket(sixTeam);

    expect(positions.get(3)!.row).toBe(positions.get(1)!.row);
    expect(positions.get(4)!.row).toBe(positions.get(2)!.row);
  });

  it('sits a placement game below the main games in its column, unconnected', () => {
    const { positions, connectors } = layoutBracket(sixTeam);

    expect(positions.get(6)!.column).toBe(2);
    // Clear of the final, which is a whole game tall.
    expect(positions.get(6)!.row).toBeGreaterThanOrEqual(
      positions.get(5)!.row + 1,
    );
    expect(connectors.some(c => c.from === 6 || c.to === 6)).toBe(false);
  });

  it('never stacks two games in the same spot', () => {
    const { positions } = layoutBracket(sixTeam);

    const spots = [...positions.values()].map(p => `${p.column}:${p.row}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it('is tall enough for the lowest game', () => {
    const { positions, rowCount } = layoutBracket(sixTeam);

    expect(rowCount).toBeGreaterThanOrEqual(
      Math.max(...[...positions.values()].map(p => p.row)) + 1,
    );
  });

  it('draws a lone game with no links as a main game', () => {
    const { positions, connectors } = layoutBracket([game(1, 1)]);

    expect(positions.get(1)).toEqual({ column: 0, row: 0 });
    expect(connectors).toEqual([]);
  });

  it('ignores a link to a game the bracket does not have, and survives a cycle', () => {
    const { connectors, positions } = layoutBracket([
      game(1, 1, { topFromMatchupId: 99, bottomFromMatchupId: 2 }),
      game(2, 2, { topFromMatchupId: 1 }),
    ]);

    expect(positions.size).toBe(2);
    expect(connectors.every(c => c.from !== 99)).toBe(true);
  });
});
