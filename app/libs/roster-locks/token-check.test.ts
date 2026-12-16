import { checkSleeperAuthToken } from './token-check.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminAlerts from '~/libs/admin-alerts.server';

vi.mock('~/libs/admin-alerts.server', () => ({ postAdminAlert: vi.fn() }));

// Monday, 9am Pacific.
const now = new Date('2026-12-14T17:00:00Z');

const tokenExpiring = (iso: string) => {
  const exp = new Date(iso).getTime() / 1000;
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  return `header.${payload}.signature`;
};
const HEALTHY = tokenExpiring('2027-06-01T00:00:00Z');

describe('checkSleeperAuthToken', () => {
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };
  const mockFetch = vi.fn();
  const alerts = vi.mocked(adminAlerts.postAdminAlert);

  const respond = (body: unknown, status = 200) =>
    mockFetch.mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => body,
    });

  beforeEach(() => {
    vi.resetAllMocks();
    alerts.mockResolvedValue({ status: 'posted', messages: 1 });
    globalThis.fetch = mockFetch;
    process.env.NODE_ENV = 'production';
    process.env.SLEEPER_AUTH_TOKEN = HEALTHY;
    respond({ data: { me: { user_id: '1' } } });
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env = { ...realEnv };
  });

  it('stays quiet for a healthy token', async () => {
    const report = await checkSleeperAuthToken(now);

    expect(report.success).toBe(true);
    expect(alerts).not.toHaveBeenCalled();
  });

  it('alerts, with the steps to replace it, when the token is missing', async () => {
    process.env.SLEEPER_AUTH_TOKEN = '';

    await checkSleeperAuthToken(now);

    expect(alerts).toHaveBeenCalledTimes(1);
    expect(alerts.mock.calls[0][0]).toContain('not set');
    expect(alerts.mock.calls[0][0]).toContain('restart the app and scheduler');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('alerts when Sleeper rejects the token', async () => {
    respond({ errors: [{ code: 'unauthorized', message: 'Unauthorized' }] });

    const report = await checkSleeperAuthToken(now);

    expect(alerts).toHaveBeenCalledTimes(1);
    expect(alerts.mock.calls[0][0]).toContain('rejected');
    expect(JSON.stringify([report, alerts.mock.calls])).not.toContain(HEALTHY);
  });

  it.each([
    ['2027-01-13T17:00:00Z', 1],
    ['2027-01-14T17:00:00Z', 0],
  ])('with a token expiring %s posts %i alerts', async (expiry, count) => {
    process.env.SLEEPER_AUTH_TOKEN = tokenExpiring(expiry);

    await checkSleeperAuthToken(now);

    expect(alerts).toHaveBeenCalledTimes(count);
  });

  it('posts nothing for a Sleeper outage or a network error', async () => {
    respond(null, 503);
    const outage = await checkSleeperAuthToken(now);
    mockFetch.mockRejectedValue(new Error('ECONNRESET'));
    await checkSleeperAuthToken(now);

    expect(alerts).not.toHaveBeenCalled();
    expect(outage.message).not.toContain('rejected');
  });

  it('does nothing outside production', async () => {
    process.env.NODE_ENV = 'development';
    process.env.SLEEPER_AUTH_TOKEN = '';

    const report = await checkSleeperAuthToken(now);

    expect(report.message).toContain('production');
    expect(alerts).not.toHaveBeenCalled();
  });
});
