/** The most a database `Int` holds. Asking for anything higher is an error. */
const MAX_INT = 2 ** 31 - 1;

/**
 * A whole number written in digits, as `$year` and `$week` are, or null for
 * anything else. For a layout that only reads the year to draw its navigation
 * and leaves the 404 to the page inside it.
 */
export function readNumberParam(param: string | undefined): number | null {
  if (!param || !/^\d+$/.test(param)) return null;
  const value = Number(param);
  return value <= MAX_INT ? value : null;
}

/**
 * The `$year` or `$week` a page is for.
 *
 * @throws a 404 `Response` when the param is missing or is not a whole number
 *   written in digits
 */
export function requireNumberParam(
  param: string | undefined,
  notFoundMessage: string,
): number {
  const value = readNumberParam(param);
  if (value === null) throw new Response(notFoundMessage, { status: 404 });
  return value;
}
