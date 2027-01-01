import type { LoaderFunctionArgs } from '@remix-run/node';
import { redirect } from '@remix-run/node';
import {
  profileTabPath,
  requireProfileAccess,
} from '~/models/profile/access.server';
import { getUserHandle } from '~/models/user.server';

/**
 * Profiles used to live at /members/:userId. Those links are still around in
 * Discord, so send them on to /u/:handle, keeping the tab, and following a
 * merge to the member who absorbed the account.
 */
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  await requireProfileAccess(request);

  const userId = params['*']?.split('/')[0];
  const handle = userId ? await getUserHandle(userId) : null;
  if (!handle) throw new Response('Member not found', { status: 404 });

  throw redirect(profileTabPath(handle, new URL(request.url).pathname), 301);
};
