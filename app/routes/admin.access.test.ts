import type { LoaderFunctionArgs } from '@remix-run/node';
import { readdirSync } from 'fs';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';

// Refuses everyone, so anything that runs before the check, or without
// awaiting it, shows up as something other than the refusal.
vi.mock('~/services/auth.server', () => {
  const refuse = async () => {
    throw new Response('Refused', { status: 403 });
  };
  return {
    requireAdmin: refuse,
    requireEditor: refuse,
    requirePodcastEditor: refuse,
  };
});
vi.mock('~/db.server', () => ({ prisma: {} }));
vi.mock('../../bot/utils');

const ROUTES = readdirSync(__dirname).filter(
  file => /^admin\b.*\.tsx$/.test(file) && !file.includes('.test.'),
);

describe('admin routes', () => {
  // A parent's loader does not guard its children, so a page with no loader of
  // its own is open to anyone who can see the admin section.
  it.each(ROUTES)('%s checks for a role before anything else', async file => {
    const route = await import(join(__dirname, file));
    expect(route.loader).toBeTypeOf('function');

    for (const run of [route.loader, route.action]) {
      if (!run) continue;
      const args = {
        request: new Request('http://test/admin'),
        params: {},
        context: {},
      } as LoaderFunctionArgs;
      await expect(run(args)).rejects.toMatchObject({ status: 403 });
    }
  });
});
