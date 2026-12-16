import { countSleeperCall } from './client.server';
import { z } from 'zod';

/**
 * Sleeper calls made as the commissioner account. Everything else on the site
 * reads Sleeper without a login; keep it that way, so the token only ever goes
 * out from here.
 *
 * Nothing thrown from this file carries the token. Errors are written here
 * rather than passed on, since a failed request's own error can hold its
 * headers.
 */
const SLEEPER_GRAPHQL = 'https://api.sleeper.app/graphql';

/** The commissioner account's token, or null when the server has none. */
export const sleeperAuthToken = () =>
  process.env.SLEEPER_AUTH_TOKEN?.trim() || null;

/** Why this process may not write to Sleeper, or null when it may. */
export function sleeperWritesOffReason() {
  if (process.env.NODE_ENV !== 'production') {
    return 'Sleeper is only written to in production';
  }
  return sleeperAuthToken() ? null : 'SLEEPER_AUTH_TOKEN is not set';
}

/**
 * - `unauthorized`: Sleeper rejected the token
 * - `unavailable`: no usable answer, from a network error or an outage
 * - `refused`: Sleeper answered, and did not do what was asked
 */
export type SleeperCommissionerErrorKind =
  | 'unauthorized'
  | 'unavailable'
  | 'refused';

export class SleeperCommissionerError extends Error {
  constructor(readonly kind: SleeperCommissionerErrorKind, message: string) {
    super(message);
    this.name = 'SleeperCommissionerError';
  }
}

const graphqlResponseJson = z.object({
  data: z.unknown(),
  errors: z
    .array(z.object({ message: z.unknown(), code: z.unknown() }))
    .nullish(),
});

async function commissionerRequest(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<unknown> {
  const token = sleeperAuthToken();
  if (!token) {
    throw new SleeperCommissionerError(
      'unauthorized',
      'SLEEPER_AUTH_TOKEN is not set',
    );
  }

  countSleeperCall();
  let res: Response;
  try {
    res = await fetch(SLEEPER_GRAPHQL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Platform': 'web',
        // Sleeper takes the raw token, with no "Bearer" prefix.
        Authorization: token,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new SleeperCommissionerError(
      'unavailable',
      'Could not reach Sleeper',
    );
  }

  // Not 403: a firewall in front of Sleeper can send that whatever the token is.
  if (res.status === 401) {
    throw new SleeperCommissionerError(
      'unauthorized',
      'Sleeper rejected the token (HTTP 401)',
    );
  }
  if (!res.ok) {
    throw new SleeperCommissionerError(
      'unavailable',
      `Sleeper answered HTTP ${res.status}`,
    );
  }

  const body = graphqlResponseJson.safeParse(
    await res.json().catch(() => undefined),
  );
  if (!body.success) {
    throw new SleeperCommissionerError(
      'unavailable',
      'Sleeper sent an answer that could not be read',
    );
  }

  // GraphQL errors arrive with HTTP 200.
  const { data, errors } = body.data;
  if (errors && errors.length > 0) {
    if (errors.some(error => error.code === 'unauthorized')) {
      throw new SleeperCommissionerError(
        'unauthorized',
        'Sleeper rejected the token',
      );
    }
    const reason = errors
      .map(error => error.message)
      .filter(message => typeof message === 'string')
      .join('; ')
      .replaceAll(token, '[token]')
      .slice(0, 200);
    throw new SleeperCommissionerError(
      'refused',
      `Sleeper returned an error: ${reason || 'no reason given'}`,
    );
  }

  return data;
}

const LOCK_ROSTER = `mutation roster_update_settings(
  $leagueId: String!, $rosterId: Int!, $k_settings: [String], $v_settings: [Int]
) {
  roster_update_settings(
    league_id: $leagueId, roster_id: $rosterId,
    k_settings: $k_settings, v_settings: $v_settings
  ) {
    roster_id league_id settings
  }
}`;

const lockRosterJson = z.object({
  roster_update_settings: z.object({
    settings: z.object({ locked: z.literal(1) }),
  }),
});

/**
 * Locks one roster, and throws unless Sleeper confirms it.
 *
 * `settings` must be everything Sleeper just returned for the roster, and all of
 * it is sent back. It is not known whether Sleeper merges settings or replaces
 * them, and replacing them with `locked` alone would wipe the team's record,
 * points and FAAB used. A setting that is not a whole number can't be sent, so
 * it stops the write rather than being left out.
 */
export async function lockRoster(
  sleeperLeagueId: string,
  rosterId: number,
  settings: Record<string, unknown>,
): Promise<void> {
  const off = sleeperWritesOffReason();
  if (off) throw new SleeperCommissionerError('refused', off);

  if (Object.keys(settings).every(key => key === 'locked')) {
    throw new SleeperCommissionerError(
      'refused',
      'Not written: Sleeper returned no other roster settings to send back',
    );
  }

  const entries = Object.entries({ ...settings, locked: 1 });
  const unsendable = entries.filter(
    ([, value]) => value !== null && !Number.isInteger(value),
  );
  if (unsendable.length > 0) {
    throw new SleeperCommissionerError(
      'refused',
      `Not written: cannot send back the roster settings ${unsendable
        .map(([key]) => key)
        .join(', ')}`,
    );
  }

  const data = await commissionerRequest(LOCK_ROSTER, {
    leagueId: sleeperLeagueId,
    rosterId,
    k_settings: entries.map(([key]) => key),
    v_settings: entries.map(([, value]) => value),
  });

  if (!lockRosterJson.safeParse(data).success) {
    throw new SleeperCommissionerError(
      'refused',
      'Sleeper did not confirm the lock',
    );
  }
}

const meJson = z.object({ me: z.object({}) });

/**
 * Asks Sleeper whether it still accepts the token, without changing anything.
 * Only a clear "unauthorized" is a rejection; anything else that goes wrong says
 * nothing about the token.
 */
export async function checkSleeperToken(): Promise<
  'valid' | 'rejected' | 'unavailable'
> {
  try {
    const data = await commissionerRequest('{ me { user_id } }');
    return meJson.safeParse(data).success ? 'valid' : 'unavailable';
  } catch (error) {
    return error instanceof SleeperCommissionerError &&
      error.kind === 'unauthorized'
      ? 'rejected'
      : 'unavailable';
  }
}

/** When the token expires, read from the token itself, or null if it can't be. */
export function sleeperTokenExpiry(token: string): Date | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
    );
    return typeof payload.exp === 'number'
      ? new Date(payload.exp * 1000)
      : null;
  } catch {
    return null;
  }
}

/** Ends every alert about the token, so whoever reads it can fix it. */
export const REPLACE_TOKEN_STEPS =
  'To replace it: log in to Sleeper in a browser as the commissioner account, copy the `Authorization` request header from any GraphQL request, update `SLEEPER_AUTH_TOKEN` on the server, and restart the app and scheduler.';
