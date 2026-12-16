import { resetSleeperCallCount, sleeperCallCount } from './client.server';
import {
  checkSleeperToken,
  lockRoster,
  sleeperTokenExpiry,
} from './commissioner.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = 'header.secret-payload.signature';

/** The setting names the web client's captured request sent. */
const settings = {
  fpts: 1500,
  fpts_against: 1400,
  fpts_against_decimal: 12,
  fpts_decimal: 34,
  losses: 5,
  ppts: 1700,
  ppts_decimal: 1,
  ties: 0,
  total_moves: 20,
  waiver_budget_used: 88,
  waiver_position: 3,
  wins: 9,
};

describe('Sleeper commissioner client', () => {
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };
  const mockFetch = vi.fn();

  beforeEach(() => {
    mockFetch.mockReset();
    globalThis.fetch = mockFetch;
    process.env.NODE_ENV = 'production';
    process.env.SLEEPER_AUTH_TOKEN = TOKEN;
    resetSleeperCallCount();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env = { ...realEnv };
  });

  const respond = (body: unknown, status = 200) =>
    mockFetch.mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => body,
    });
  const respondLocked = (locked?: number) =>
    respond({
      data: { roster_update_settings: { settings: { ...settings, locked } } },
    });

  const failureOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as Error & { kind: string };
    }
    throw new Error('Expected the call to fail');
  };

  it('sends every setting back unchanged with locked set to 1', async () => {
    respondLocked(1);

    await lockRoster('league-1', 4, { ...settings, locked: 0 });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.sleeper.app/graphql');
    expect(init.headers).toMatchObject({
      Authorization: TOKEN,
      'X-Platform': 'web',
    });
    const { query, variables } = JSON.parse(init.body);
    expect(query).toContain('mutation roster_update_settings');
    expect(variables.leagueId).toBe('league-1');
    expect(variables.rosterId).toBe(4);
    expect(variables.k_settings).toHaveLength(13);
    const sent = Object.fromEntries(
      variables.k_settings.map((key: string, index: number) => [
        key,
        variables.v_settings[index],
      ]),
    );
    expect(sent).toEqual({ ...settings, locked: 1 });
    expect(sleeperCallCount()).toBe(1);
  });

  it('adds locked when Sleeper did not return it', async () => {
    respondLocked(1);

    await lockRoster('league-1', 4, settings);

    const { variables } = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(variables.k_settings.at(-1)).toBe('locked');
    expect(variables.v_settings.at(-1)).toBe(1);
  });

  it('refuses to write settings it cannot send back as they were', async () => {
    const error = await failureOf(
      lockRoster('league-1', 4, { ...settings, note: 'hello' }),
    );

    expect(error.message).toContain('note');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([{}, { locked: 0 }])(
    'never sends locked alone, given the settings %j',
    async empty => {
      await failureOf(lockRoster('league-1', 4, empty));

      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it.each([0, undefined])(
    'fails when the response has locked as %s',
    async locked => {
      respondLocked(locked);

      const error = await failureOf(lockRoster('league-1', 4, settings));
      expect(error.kind).toBe('refused');
    },
  );

  it('fails on GraphQL errors that arrive with HTTP 200', async () => {
    respond({ data: null, errors: [{ message: 'Nope', code: 'bad' }] });

    const error = await failureOf(lockRoster('league-1', 4, settings));
    expect(error.kind).toBe('refused');
    expect(error.message).toContain('Nope');
  });

  it('never writes outside production or without a token', async () => {
    process.env.NODE_ENV = 'development';
    await failureOf(lockRoster('league-1', 4, settings));

    process.env.NODE_ENV = 'production';
    process.env.SLEEPER_AUTH_TOKEN = '';
    await failureOf(lockRoster('league-1', 4, settings));

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the token out of every failure', async () => {
    const failures = [
      () => mockFetch.mockRejectedValue(new Error(`Invalid header ${TOKEN}`)),
      () => respond({ errors: [{ message: `Bad token ${TOKEN}` }] }),
      () => respond({ authorization: TOKEN }, 500),
      () => respond({ data: { roster_update_settings: TOKEN } }),
    ];

    for (const fail of failures) {
      fail();
      const error = await failureOf(lockRoster('league-1', 4, settings));
      const everything = [
        error.message,
        error.stack,
        String(error.cause),
        JSON.stringify(error, Object.getOwnPropertyNames(error)),
      ].join('\n');
      expect(everything).not.toContain(TOKEN);
      expect(everything).not.toContain('secret-payload');
    }
  });

  describe('checkSleeperToken', () => {
    it('accepts a token Sleeper knows', async () => {
      respond({ data: { me: { user_id: '1' } } });
      expect(await checkSleeperToken()).toBe('valid');
    });

    it('reports a token Sleeper rejects', async () => {
      respond({
        data: { me: null },
        errors: [{ code: 'unauthorized', message: 'Unauthorized' }],
      });
      expect(await checkSleeperToken()).toBe('rejected');

      respond(null, 401);
      expect(await checkSleeperToken()).toBe('rejected');
    });

    it('does not call an outage a rejected token', async () => {
      respond(null, 502);
      expect(await checkSleeperToken()).toBe('unavailable');

      // What a firewall answers, whatever the token.
      respond(null, 403);
      expect(await checkSleeperToken()).toBe('unavailable');

      mockFetch.mockRejectedValue(new Error('ECONNRESET'));
      expect(await checkSleeperToken()).toBe('unavailable');

      respond({ errors: [{ code: 'internal', message: 'Oops' }] });
      expect(await checkSleeperToken()).toBe('unavailable');
    });
  });

  it('reads the expiry date out of the token', () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1800000000 })).toString(
      'base64url',
    );
    expect(sleeperTokenExpiry(`header.${payload}.signature`)).toEqual(
      new Date('2027-01-15T08:00:00Z'),
    );
    expect(sleeperTokenExpiry('not a token')).toBeNull();
  });
});
