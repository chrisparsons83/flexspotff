import { readNumberParam, requireNumberParam } from './number-params';
import { describe, expect, it } from 'vitest';

const BAD = [
  ['missing', undefined],
  ['empty', ''],
  ['not a number', 'abc'],
  ['a number with letters after it', '2026abc'],
  ['a fraction', '3.5'],
  ['a whole number with a point', '3.0'],
  ['negative', '-1'],
  ['an exponent', '2e3'],
  ['hexadecimal', '0x10'],
  ['padded with a space', ' 3'],
  ['too big for the database', '99999999999'],
] as const;

describe('requireNumberParam', () => {
  it.each([
    ['2026', 2026],
    ['3', 3],
    ['0', 0],
  ])('reads %s', (param, value) => {
    expect(requireNumberParam(param, 'No such week')).toBe(value);
  });

  it.each(BAD)('is a 404 when %s', async (_why, param) => {
    let thrown: unknown;
    try {
      requireNumberParam(param, 'No such week');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(404);
    expect(await (thrown as Response).text()).toBe('No such week');
  });
});

describe('readNumberParam', () => {
  it('reads a whole number', () => {
    expect(readNumberParam('2026')).toBe(2026);
  });

  it.each(BAD)('is null when %s', (_why, param) => {
    expect(readNumberParam(param)).toBeNull();
  });
});
