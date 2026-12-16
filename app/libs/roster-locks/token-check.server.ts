import { DateTime } from 'luxon';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import {
  checkSleeperToken,
  REPLACE_TOKEN_STEPS,
  sleeperAuthToken,
  sleeperTokenExpiry,
} from '~/libs/sleeper/commissioner.server';

/** How long before the token expires the weekly alert starts. */
const EXPIRY_WARNING_DAYS = 30;

/**
 * Checks the commissioner token all year, so a dead one is found well before the
 * playoffs need it, and alerts admins on every run until it is fixed. Sleeper
 * being down says nothing about the token, so that posts no alert and only fails
 * the run.
 */
export async function checkSleeperAuthToken(
  now = new Date(),
): Promise<{ success: boolean; message: string }> {
  if (process.env.NODE_ENV !== 'production') {
    return {
      success: true,
      message: 'The Sleeper token is only checked in production',
    };
  }

  const { problem, unreachable } = await findProblem(now);
  if (!problem) {
    return unreachable
      ? {
          success: false,
          message: 'Sleeper gave no usable answer, so the token is unchecked',
        }
      : { success: true, message: 'The Sleeper token is good' };
  }

  // A Discord failure is left to throw: the alert is all this job does.
  const result = await postAdminAlert(
    `**Sleeper token:** ${problem} Eliminated teams cannot be locked without a working token.\n${REPLACE_TOKEN_STEPS}`,
  );
  return {
    success: true,
    message:
      result.status === 'posted'
        ? problem
        : `${problem} No alert posted: ${result.reason}`,
  };
}

async function findProblem(
  now: Date,
): Promise<{ problem?: string; unreachable?: boolean }> {
  const token = sleeperAuthToken();
  if (!token) return { problem: '`SLEEPER_AUTH_TOKEN` is not set.' };

  const status = await checkSleeperToken();
  if (status === 'rejected') return { problem: 'Sleeper rejected it.' };

  // Read from the token itself, so an expiry is still caught in an outage.
  const expiry = sleeperTokenExpiry(token);
  if (
    expiry &&
    expiry <=
      DateTime.fromJSDate(now).plus({ days: EXPIRY_WARNING_DAYS }).toJSDate()
  ) {
    const date = DateTime.fromJSDate(expiry)
      .setZone('America/Los_Angeles')
      .toFormat('MMMM d, yyyy');
    return {
      problem: `It ${expiry <= now ? 'expired' : 'expires'} on ${date}.`,
    };
  }

  return { unreachable: status === 'unavailable' };
}
