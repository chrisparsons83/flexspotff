import { ClientError } from 'graphql-request';
import { ZodError } from 'zod';

/** What went wrong, in words fit for an alert and a stored job error. */
export function errorMessage(error: unknown) {
  if (error instanceof ZodError) return 'Sleeper sent an unexpected answer';
  // Its own message holds the whole request and response.
  if (error instanceof ClientError) {
    return `Sleeper's scores request failed (HTTP ${error.response.status})`;
  }
  return error instanceof Error ? error.message : 'Unknown error';
}
