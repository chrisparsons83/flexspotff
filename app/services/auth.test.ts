import {
  loadSessionMember,
  profileFromLogin,
  requireAdmin,
  requireEditor,
  requirePodcastEditor,
  requireUser,
} from './auth.server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { mergeUsers } from '~/models/userMerge.server';
import { sessionStorage } from '~/services/session.server';
import {
  SERVER_DISCORD_ADMIN_ROLE_ID,
  SERVER_DISCORD_PODCAST_ADMIN_ROLE_ID,
} from '~/utils/constants';
import { truncateDB } from '~/utils/vitest';

describe('profileFromLogin', () => {
  const account = {
    id: '101',
    username: 'pandabair',
    global_name: 'Panda Bair',
    avatar: 'user-hash',
  };

  it('reads the display name, not just the handle', () => {
    const profile = profileFromLogin(account, {
      ok: true,
      json: { nick: null, avatar: 'guild-hash', roles: ['r1'] },
    });

    expect(profile).toEqual({
      discordId: '101',
      username: 'pandabair',
      globalName: 'Panda Bair',
      userAvatar: 'user-hash',
      inGuild: true,
      nick: null,
      guildAvatar: 'guild-hash',
      roles: ['r1'],
    });
  });

  it('reports someone who is not in the server', () => {
    const profile = profileFromLogin(account, {
      ok: false,
      json: {},
    });

    expect(profile.inGuild).toBe(false);
  });
});

describe('loadSessionMember', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  const makeUser = (discordId: string, discordName: string) =>
    prisma.user.create({
      data: { discordId, handle: discordId, discordName, discordAvatar: '' },
    });

  it('returns the member as they are now, not as the cookie remembers', async () => {
    const user = await makeUser('101', 'Old Nick');
    await prisma.user.update({
      where: { id: user.id },
      data: { discordName: 'New Nick', discordRoles: ['admin'] },
    });

    const loaded = await loadSessionMember({ id: user.id });

    expect(loaded?.discordName).toBe('New Nick');
    expect(loaded?.discordRoles).toEqual(['admin']);
  });

  it('follows a merge made since they logged in', async () => {
    const [alt, main, admin] = await Promise.all([
      makeUser('201', 'Alt'),
      makeUser('202', 'Main'),
      makeUser('203', 'Admin'),
    ]);
    await mergeUsers(alt.id, main.id, admin.id);

    expect((await loadSessionMember({ id: alt.id }))?.id).toBe(main.id);
  });

  it('has nobody for a deleted member', async () => {
    expect(await loadSessionMember({ id: 'gone' })).toBeNull();
  });
});

describe('access helpers', () => {
  const forceAdmin = process.env.FORCE_ADMIN;

  beforeEach(async () => {
    await truncateDB();
    // The test env makes everyone an admin.
    process.env.FORCE_ADMIN = 'off';
  });

  afterEach(() => {
    process.env.FORCE_ADMIN = forceAdmin;
  });

  /** A request from a member with these roles, carrying a real session. */
  const requestFrom = async (discordRoles: string[]) => {
    const user = await prisma.user.create({
      data: {
        discordId: '301',
        handle: '301',
        discordName: 'Member',
        discordAvatar: '',
        discordRoles,
      },
    });
    const session = await sessionStorage.getSession();
    session.set('_session', { id: user.id });
    const cookie = (await sessionStorage.commitSession(session)).split(';')[0];
    // The test DOM's Request drops a cookie header, and the session only needs
    // the one header read.
    const request = {
      headers: { get: () => cookie },
    } as unknown as Request;
    return { user, request };
  };

  const loggedOut = { headers: { get: () => null } } as unknown as Request;

  const thrownBy = async (promise: Promise<unknown>): Promise<Response> => {
    const error = await promise.then(
      () => null,
      e => e,
    );
    expect(error).not.toBeNull();
    return error;
  };

  const ADMIN = [SERVER_DISCORD_ADMIN_ROLE_ID];
  const PODCAST = [SERVER_DISCORD_PODCAST_ADMIN_ROLE_ID];

  it.each([
    ['requireUser', requireUser],
    ['requireAdmin', requireAdmin],
    ['requireEditor', requireEditor],
    ['requirePodcastEditor', requirePodcastEditor],
  ])('%s sends someone logged out to log in', async (_name, helper) => {
    const response = await thrownBy(helper(loggedOut));

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/login');
  });

  it.each([
    ['requireAdmin', requireAdmin, [], 'the site’s admins'],
    ['requireAdmin', requireAdmin, PODCAST, 'the site’s admins'],
    ['requireEditor', requireEditor, [], 'admins and podcast editors'],
    ['requirePodcastEditor', requirePodcastEditor, [], 'podcast editors'],
  ])(
    '%s refuses a member without the role',
    async (_name, helper, roles, who) => {
      const { request } = await requestFrom(roles);
      const response = await thrownBy(helper(request));

      expect(response.status).toBe(403);
      expect(await response.text()).toBe(`This page is for ${who}.`);
    },
  );

  it.each([
    ['requireUser', requireUser, []],
    ['requireAdmin', requireAdmin, ADMIN],
    ['requireEditor', requireEditor, ADMIN],
    ['requireEditor', requireEditor, PODCAST],
    ['requirePodcastEditor', requirePodcastEditor, ADMIN],
    ['requirePodcastEditor', requirePodcastEditor, PODCAST],
  ])('%s returns a member who is allowed', async (_name, helper, roles) => {
    const { user, request } = await requestFrom(roles);

    expect((await helper(request)).id).toBe(user.id);
  });

  it('lets anyone logged in through as an admin under FORCE_ADMIN', async () => {
    process.env.FORCE_ADMIN = 'on';
    const { user, request } = await requestFrom([]);

    expect((await requireAdmin(request)).id).toBe(user.id);
    expect((await requireEditor(request)).id).toBe(user.id);
  });
});
