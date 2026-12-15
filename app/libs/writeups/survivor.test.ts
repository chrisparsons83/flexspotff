import type { WriteupPool } from './survivor';
import {
  decidedWeek,
  isPoolRunning,
  survivorNotReady,
  survivorPoolFigures,
} from './survivor';
import { describe, expect, it } from 'vitest';

type Result = 'WIN' | 'LOSS' | 'PENDING';

/** An entry from its results by week, starting at week 1; null is no pick. */
const entry = (
  name: string,
  results: (Result | null)[],
  overrides: Partial<WriteupPool['entries'][number]> = {},
): WriteupPool['entries'][number] => ({
  id: name,
  displayName: name,
  user: null,
  eliminatedWeek: null,
  survivedWeek: results.filter(result => result === 'WIN').length,
  finish: null,
  picks: results.flatMap((result, index) =>
    result ? [{ week: index + 1, team: 'KC', result }] : [],
  ),
  ...overrides,
});

const pool = (overrides: Partial<WriteupPool> = {}): WriteupPool => ({
  id: 'pool',
  name: 'Part 1',
  startWeek: 1,
  isComplete: false,
  lastSyncedAt: new Date('2026-09-16T12:00:00Z'),
  entries: [
    entry('ann', ['WIN', 'WIN']),
    entry('bob', ['WIN', 'LOSS'], { eliminatedWeek: 2 }),
    entry('cat', ['WIN', null], { eliminatedWeek: 2 }),
    entry('dee', ['LOSS'], { eliminatedWeek: 1 }),
    entry('eve', ['WIN', 'WIN']),
  ],
  ...overrides,
});

const decided = pool({
  isComplete: true,
  entries: [
    entry('ann', ['WIN', 'WIN', 'WIN'], { finish: 1 }),
    entry('bob', ['WIN', 'LOSS'], { eliminatedWeek: 2, finish: 2 }),
  ],
});

describe('the weeks a pool runs', () => {
  it('goes on until the pool is decided', () => {
    expect(isPoolRunning(pool(), 9)).toBe(true);
    expect(decidedWeek(pool())).toBeNull();

    // The winner kept picking in week 3, but it was over in week 2.
    expect(decidedWeek(decided)).toBe(2);
    expect(isPoolRunning(decided, 2)).toBe(true);
    expect(isPoolRunning(decided, 3)).toBe(false);
  });

  it('starts with the first pick', () => {
    expect(isPoolRunning(pool({ startWeek: 3 }), 2)).toBe(false);
    expect(isPoolRunning(pool({ entries: [entry('ann', [])] }), 1)).toBe(false);
  });

  it('ends with the season when more than one is left', () => {
    const shared = pool({
      isComplete: true,
      entries: [
        entry('ann', ['WIN', 'WIN', 'WIN'], { finish: 1 }),
        entry('bob', ['WIN', 'WIN', 'WIN'], { finish: 1 }),
        entry('cat', ['LOSS'], { eliminatedWeek: 1, finish: 3 }),
      ],
    });

    expect(decidedWeek(shared)).toBe(3);
    expect(survivorPoolFigures(shared, 3).winners).toHaveLength(2);
  });
});

describe('when a Survivor week can be posted', () => {
  const monday = {
    status: 'complete',
    gameStartTime: new Date('2026-09-15T00:15:00Z'),
  };

  it('waits for the games, a sync after them, and every pick', () => {
    expect(survivorNotReady(2, [pool()], [monday])).toBeNull();
    expect(survivorNotReady(2, [pool()], [])).toContain('NFL games to finish');
    expect(
      survivorNotReady(2, [pool()], [monday, { ...monday, status: 'in_game' }]),
    ).toContain('NFL games to finish');
    expect(
      survivorNotReady(
        2,
        [pool({ lastSyncedAt: new Date('2026-09-15T02:50:00Z') })],
        [monday],
      ),
    ).toContain('has not synced');
    expect(
      survivorNotReady(
        2,
        [pool({ entries: [entry('ann', ['WIN', 'PENDING'])] })],
        [monday],
      ),
    ).toContain('picks to settle');
  });
});

describe('how a week went', () => {
  it('is told as it stood at the end of that week', () => {
    const week1 = survivorPoolFigures(pool(), 1);
    expect(week1.summary).toMatchObject({ aliveBefore: 5, aliveAfter: 4 });
    expect(week1.left.map(member => member.name)).toEqual([
      'ann',
      'bob',
      'cat',
      'eve',
    ]);

    const week2 = survivorPoolFigures(pool(), 2);
    expect(week2.out.map(({ member, team }) => [member.name, team])).toEqual([
      ['bob', 'KC'],
      ['cat', null],
    ]);
    expect(week2.winners).toBeNull();
  });

  it('names a winner only in the week the pool was decided', () => {
    expect(survivorPoolFigures(decided, 1).winners).toBeNull();
    expect(survivorPoolFigures(decided, 2).winners).toEqual([
      { discordId: null, name: 'ann' },
    ]);
  });
});
