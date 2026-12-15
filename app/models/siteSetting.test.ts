import {
  copySettingsFromEnv,
  getLeagueSettings,
  getSetting,
  getSettingValues,
  setSetting,
  settingValueError,
} from './siteSetting.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import { truncateDB } from '~/utils/vitest';

const CHANNEL = '123456789012345678';
const ROLE = '223456789012345678';

const createAdmin = () =>
  prisma.user.create({
    data: {
      discordId: '1',
      discordName: 'Admin',
      discordAvatar: '',
      handle: 'admin',
    },
  });

describe('site settings', () => {
  beforeEach(truncateDB);

  it('reads a setting nobody has set as null', async () => {
    expect(await getSetting('omniChannelId')).toBeNull();
    expect(await getSettingValues(['omniChannelId', 'omniRoleId'])).toEqual({
      omniChannelId: null,
      omniRoleId: null,
    });
  });

  it('reads a cleared setting as not set', async () => {
    const admin = await createAdmin();
    await setSetting('omniChannelId', CHANNEL, admin.id);
    expect(await getSetting('omniChannelId')).toBe(CHANNEL);

    await setSetting('omniChannelId', '', admin.id);
    expect(await getSetting('omniChannelId')).toBeNull();
  });

  it('reads several settings at once', async () => {
    const admin = await createAdmin();
    await setSetting('omniRoleId', ROLE, admin.id);

    expect(await getSettingValues(['omniChannelId', 'omniRoleId'])).toEqual({
      omniChannelId: null,
      omniRoleId: ROLE,
    });
  });

  it('keys league settings by league, leaving out the ones not set', async () => {
    const admin = await createAdmin();
    await setSetting('dragonWaiverChannelId', CHANNEL, admin.id);
    await setSetting('monarchRoleId', ROLE, admin.id);

    expect(await getLeagueSettings('WaiverChannelId')).toEqual({
      dragon: CHANNEL,
    });
    expect(await getLeagueSettings('RoleId')).toEqual({ monarch: ROLE });
  });
});

describe('settingValueError', () => {
  it.each([
    ['omniChannelId', CHANNEL],
    ['admiralRoleId', '12345678901234567890'],
    ['sleeperAdminId', '42'],
    // Empty clears the setting.
    ['omniChannelId', ''],
  ] as const)('accepts %s = "%s"', (key, value) => {
    expect(settingValueError(key, value)).toBeNull();
  });

  it.each([
    ['omniChannelId', '1234567890123456', '17 to 20 digits'],
    ['admiralRoleId', '123456789012345678901', '17 to 20 digits'],
    ['sleeperAdminId', 'FFDiscordAdmin', 'digits only'],
  ] as const)('refuses %s = "%s"', (key, value, message) => {
    expect(settingValueError(key, value)).toContain(message);
  });
});

describe('copySettingsFromEnv', () => {
  beforeEach(async () => {
    await truncateDB();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('seeds each setting from its env var', async () => {
    const copied = await copySettingsFromEnv({
      OMNI_CHANNEL_ID: CHANNEL,
      GALAXY_ROLE_ID: ROLE,
      GALAXY_WAIVER_CHANNEL_ID: ` ${CHANNEL} `,
      FFDISCORDADMIN_SLEEPER_ID: '329096543967641600',
    });

    expect([...copied].sort()).toEqual([
      'galaxyRoleId',
      'galaxyWaiverChannelId',
      'omniChannelId',
      'sleeperAdminId',
    ]);
    expect(await getSetting('omniChannelId')).toBe(CHANNEL);
    expect(await getSetting('galaxyRoleId')).toBe(ROLE);
    expect(await getSetting('galaxyWaiverChannelId')).toBe(CHANNEL);
    expect(await getSetting('sleeperAdminId')).toBe('329096543967641600');
  });

  it('leaves out empty and invalid values', async () => {
    const copied = await copySettingsFromEnv({
      OMNI_CHANNEL_ID: '',
      OMNI_ROLE_ID: 'role ID goes here',
      LEAGUE_ANNOUNCEMENT_CHANNEL_ID: CHANNEL,
    });

    expect(copied).toEqual(['leagueAnnouncementChannelId']);
    expect(await getSetting('omniRoleId')).toBeNull();
  });

  it('does not bring back a setting an admin cleared after the copy', async () => {
    const admin = await createAdmin();
    const env = { OMNI_CHANNEL_ID: CHANNEL, OMNI_ROLE_ID: ROLE };
    await copySettingsFromEnv(env);
    await setSetting('omniChannelId', '', admin.id);

    expect(await copySettingsFromEnv(env)).toEqual([]);
    expect(await getSetting('omniChannelId')).toBeNull();
  });

  // The alerts channel was never an env var, and production already has it set.
  it('still copies when only the admin alerts channel is set', async () => {
    const admin = await createAdmin();
    await setSetting('adminAlertsChannelId', CHANNEL, admin.id);

    expect(await copySettingsFromEnv({ OMNI_ROLE_ID: ROLE })).toEqual([
      'omniRoleId',
    ]);
  });
});
