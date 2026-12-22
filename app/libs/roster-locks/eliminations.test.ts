import { settleFromScores } from './eliminations';
import { describe, expect, it } from 'vitest';
import type { SleeperBracketEntry } from '~/libs/bracket';

const game = (entry: Partial<SleeperBracketEntry> & { m: number }) =>
  ({ r: 1, ...entry } as SleeperBracketEntry);

const scores = (...rosters: readonly (readonly [number, number | null])[]) =>
  rosters.map(([roster_id, points]) => ({ roster_id, points }));

describe('settleFromScores', () => {
  it('advances the higher scorer in the winners bracket when Sleeper has no result', () => {
    const brackets = {
      WINNERS: [game({ m: 1, t1: 8, t2: 1 })],
      LOSERS: null,
    };

    const settled = settleFromScores(
      brackets,
      new Map([[1, scores([8, 120], [1, 90])]]),
    );

    expect(settled.WINNERS?.[0]).toMatchObject({ w: 8, l: 1 });
  });

  it('fills an empty slot from the earlier game it comes from, then settles it from that round', () => {
    const brackets = {
      WINNERS: [
        game({ m: 1, t1: 8, t2: 1 }),
        game({ m: 3, r: 2, t1: 7, t2: null, t2_from: { w: 1 } }),
      ],
      LOSERS: null,
    };

    const settled = settleFromScores(
      brackets,
      new Map([
        [1, scores([8, 120], [1, 90])],
        [2, scores([7, 100], [8, 110])],
      ]),
    );

    expect(settled.WINNERS?.[1]).toMatchObject({ t2: 8, w: 8, l: 7 });
  });

  it('advances the lower scorer in the losers bracket', () => {
    const brackets = {
      WINNERS: null,
      LOSERS: [game({ m: 1, t1: 4, t2: 9 })],
    };

    const settled = settleFromScores(
      brackets,
      new Map([[1, scores([4, 120], [9, 90])]]),
    );

    expect(settled.LOSERS?.[0]).toMatchObject({ w: 9, l: 4 });
  });

  it('keeps a result Sleeper has settled even when the scores disagree', () => {
    const brackets = {
      WINNERS: [game({ m: 1, t1: 8, t2: 1, w: 1, l: 8 })],
      LOSERS: null,
    };

    const settled = settleFromScores(
      brackets,
      new Map([[1, scores([8, 120], [1, 90])]]),
    );

    expect(settled.WINNERS?.[0]).toMatchObject({ w: 1, l: 8 });
  });

  it.each([
    [
      'tied',
      [
        [8, 100],
        [1, 100],
      ],
    ],
    [
      'missing for one roster',
      [
        [8, 100],
        [1, null],
      ],
    ],
    [
      'missing for both rosters',
      [
        [8, null],
        [1, null],
      ],
    ],
  ] as const)('leaves a game undecided when the points are %s', (_, points) => {
    const brackets = {
      WINNERS: [game({ m: 1, t1: 8, t2: 1 })],
      LOSERS: null,
    };

    const settled = settleFromScores(
      brackets,
      new Map([[1, scores(...points)]]),
    );

    expect(settled.WINNERS?.[0]?.w).toBeUndefined();
  });

  it('leaves a game undecided when its round has no scores', () => {
    const brackets = {
      WINNERS: [game({ m: 1, t1: 8, t2: 1 })],
      LOSERS: null,
    };

    const settled = settleFromScores(brackets, new Map());

    expect(settled.WINNERS?.[0]?.w).toBeUndefined();
  });
});
