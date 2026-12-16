import { fromSleeperWeek, toSleeperWeek } from './nfl-weeks';
import { describe, expect, it } from 'vitest';

describe('NFL weeks', () => {
  it('numbers the postseason on from the regular season', () => {
    expect(toSleeperWeek(18)).toEqual({ seasonType: 'regular', week: 18 });
    expect(toSleeperWeek(19)).toEqual({ seasonType: 'post', week: 1 });
    expect(toSleeperWeek(22)).toEqual({ seasonType: 'post', week: 4 });
    expect(fromSleeperWeek('post', 1)).toBe(19);
    expect(fromSleeperWeek('regular', 1)).toBe(1);
  });
});
