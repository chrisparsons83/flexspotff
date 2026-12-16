import { prisma } from '~/db.server';
import { Leagues, leagueLabel } from '~/utils/constants';

export type { SiteSetting } from '@prisma/client';

export type SiteSettingDefinition = {
  label: string;
  description?: string;
  kind: 'channel' | 'role' | 'sleeperUser';
};

/**
 * What each league has its own copy of, as `admiralRoleId` and so on, in the
 * order the settings page lists them.
 */
const LEAGUE_SETTINGS = {
  WaiverChannelId: { label: 'Waiver Channel ID', kind: 'channel' },
  RoleId: { label: 'Role ID', kind: 'role' },
} as const;

type LeagueSettingName = keyof typeof LEAGUE_SETTINGS;
type LeagueSettingKey = `${Leagues}${LeagueSettingName}`;

const LEAGUES = Object.values(Leagues);
const LEAGUE_SETTING_NAMES = Object.keys(
  LEAGUE_SETTINGS,
) as LeagueSettingName[];

/**
 * Each league's setting keys. Built from the Leagues list, so a new league gets
 * its settings by being added there.
 */
export const LEAGUE_SETTING_KEYS = LEAGUES.map(league => ({
  league,
  keys: LEAGUE_SETTING_NAMES.map(
    (name): LeagueSettingKey => `${league}${name}`,
  ),
}));

const leagueSettings = Object.fromEntries(
  LEAGUES.flatMap(league =>
    LEAGUE_SETTING_NAMES.map((name): [string, SiteSettingDefinition] => [
      `${league}${name}`,
      {
        label: `${leagueLabel(league)} ${LEAGUE_SETTINGS[name].label}`,
        kind: LEAGUE_SETTINGS[name].kind,
      },
    ]),
  ),
) as Record<LeagueSettingKey, SiteSettingDefinition>;

/** The settings there is one of. `group` is the settings page section. */
const SHARED_SETTINGS = {
  adminAlertsChannelId: {
    label: 'Admin Alerts Channel ID',
    description:
      'The Discord channel scheduled jobs post admin alerts to, such as QB Streaming weeks opening and changing. Leave empty to post nothing.',
    kind: 'channel',
    group: 'channels',
  },
  omniChannelId: {
    label: 'Omni Channel ID',
    description:
      'The Discord channel Omni scoring updates post to. Leave empty to post nothing.',
    kind: 'channel',
    group: 'channels',
  },
  omniRoleId: {
    label: 'Omni Role ID',
    description:
      'The Discord role pinged when a scoring update covers every Omni manager. Leave empty to ping nobody.',
    kind: 'role',
    group: 'channels',
  },
  leagueAnnouncementChannelId: {
    label: 'League Announcements Channel ID',
    description:
      'The Discord channel draft groups are announced in. Groups cannot be announced while this is empty.',
    kind: 'channel',
    group: 'channels',
  },
  qbStreamingChannelId: {
    label: 'QB Streaming Channel ID',
    kind: 'channel',
    group: 'sideGames',
  },
  spreadPoolChannelId: {
    label: 'Spread Pool Channel ID',
    kind: 'channel',
    group: 'sideGames',
  },
  locksChannelId: {
    label: 'Locks Challenge Channel ID',
    kind: 'channel',
    group: 'sideGames',
  },
  dfsSurvivorChannelId: {
    label: 'DFS Survivor Channel ID',
    kind: 'channel',
    group: 'sideGames',
  },
  survivorChannelId: {
    label: 'Survivor Channel ID',
    kind: 'channel',
    group: 'sideGames',
  },
  sleeperAdminId: {
    label: 'Admin Sleeper ID',
    description:
      'The placeholder Sleeper account that holds unclaimed teams. League syncs skip its teams. Leave empty to use the built-in account.',
    kind: 'sleeperUser',
    group: 'sleeper',
  },
} as const;

export type SiteSettingKey = keyof typeof SHARED_SETTINGS | LeagueSettingKey;

/**
 * Every setting the admin settings page can edit. A key has to be listed here
 * before anything can read or write it, so a typo is a type error rather than a
 * setting that silently never takes effect.
 */
export const SITE_SETTINGS: Record<SiteSettingKey, SiteSettingDefinition> = {
  ...SHARED_SETTINGS,
  ...leagueSettings,
};

/** The keys of the settings there is one of, by section of the settings page. */
export const sharedSettingKeys = (
  group: (typeof SHARED_SETTINGS)[keyof typeof SHARED_SETTINGS]['group'],
) =>
  (Object.keys(SHARED_SETTINGS) as (keyof typeof SHARED_SETTINGS)[]).filter(
    key => SHARED_SETTINGS[key].group === group,
  );

export const SITE_SETTING_KEYS = Object.keys(SITE_SETTINGS) as SiteSettingKey[];

export const isSiteSettingKey = (key: unknown): key is SiteSettingKey =>
  typeof key === 'string' && Object.hasOwn(SITE_SETTINGS, key);

/** A Discord channel, role or user ID: a snowflake, 17 to 20 digits. */
const isDiscordId = (value: string) => /^\d{17,20}$/.test(value);

/** Why a value can't be saved, or null when it can. Empty clears a setting. */
export function settingValueError(key: SiteSettingKey, value: string) {
  if (!value) return null;
  const { kind, label } = SITE_SETTINGS[key];
  if (kind === 'sleeperUser') {
    return /^\d+$/.test(value)
      ? null
      : `${label} must be a Sleeper user ID: digits only.`;
  }
  return isDiscordId(value)
    ? null
    : `${label} must be a Discord ID: 17 to 20 digits.`;
}

/** The setting's value, or null when nobody has set it. */
export async function getSetting(key: SiteSettingKey) {
  const row = await prisma.siteSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

/** Several settings' values in one query, null for each nobody has set. */
export async function getSettingValues<Key extends SiteSettingKey>(
  keys: readonly Key[],
) {
  const rows = await prisma.siteSetting.findMany({
    where: { key: { in: [...keys] } },
  });
  const values = new Map(rows.map(row => [row.key, row.value]));
  return Object.fromEntries(
    keys.map(key => [key, values.get(key) ?? null]),
  ) as Record<Key, string | null>;
}

export type LeagueSettingValues = Partial<Record<Leagues, string>>;

/**
 * One setting across every league, keyed by lowercase league name. A league
 * without it is left out.
 */
export async function getLeagueSettings(
  name: LeagueSettingName,
): Promise<LeagueSettingValues> {
  const values = await getSettingValues(
    LEAGUES.map(league => `${league}${name}` as const),
  );
  const byLeague: LeagueSettingValues = {};
  for (const league of LEAGUES) {
    const value = values[`${league}${name}`];
    if (value) byLeague[league] = value;
  }
  return byLeague;
}

/** Every setting that has a value, with who last changed it. */
export async function getSettings() {
  return prisma.siteSetting.findMany({
    where: { key: { in: SITE_SETTING_KEYS } },
    include: {
      updatedBy: { select: { discordName: true } },
    },
  });
}

/**
 * Saves a setting. An empty value clears it, so "not set" is always a missing
 * row rather than sometimes an empty string.
 */
export async function setSetting(
  key: SiteSettingKey,
  value: string,
  updatedById: string,
) {
  const trimmed = value.trim();
  if (!trimmed) {
    await prisma.siteSetting.deleteMany({ where: { key } });
    return null;
  }

  return prisma.siteSetting.upsert({
    where: { key },
    create: { key, value: trimmed, updatedById },
    update: { value: trimmed, updatedById },
  });
}

/**
 * The env var each setting lived in before it moved to the settings page. Only
 * the one-time copy reads these, and both can go once production has run it.
 */
const FORMER_ENV_VARS: Partial<Record<SiteSettingKey, string>> = {
  omniChannelId: 'OMNI_CHANNEL_ID',
  omniRoleId: 'OMNI_ROLE_ID',
  leagueAnnouncementChannelId: 'LEAGUE_ANNOUNCEMENT_CHANNEL_ID',
  admiralRoleId: 'ADMIRAL_ROLE_ID',
  admiralWaiverChannelId: 'ADMIRAL_WAIVER_CHANNEL_ID',
  championsRoleId: 'CHAMPIONS_ROLE_ID',
  championsWaiverChannelId: 'CHAMPIONS_WAIVER_CHANNEL_ID',
  dragonRoleId: 'DRAGON_ROLE_ID',
  dragonWaiverChannelId: 'DRAGON_WAIVER_CHANNEL_ID',
  galaxyRoleId: 'GALAXY_ROLE_ID',
  galaxyWaiverChannelId: 'GALAXY_WAIVER_CHANNEL_ID',
  monarchRoleId: 'MONARCH_ROLE_ID',
  monarchWaiverChannelId: 'MONARCH_WAIVER_CHANNEL_ID',
  sleeperAdminId: 'FFDISCORDADMIN_SLEEPER_ID',
};

/**
 * Seeds the settings that used to be env vars, and returns the keys it filled
 * in. Runs on every production start, so it does nothing once any of them has a
 * value: otherwise a setting an admin cleared would come back on the next deploy
 * for as long as its env var was still on the server.
 */
export async function copySettingsFromEnv(
  env: Record<string, string | undefined>,
): Promise<SiteSettingKey[]> {
  const keys = SITE_SETTING_KEYS.filter(key => FORMER_ENV_VARS[key]);
  const alreadySet = await prisma.siteSetting.count({
    where: { key: { in: keys } },
  });
  if (alreadySet > 0) return [];

  const settings: { key: SiteSettingKey; value: string }[] = [];
  for (const key of keys) {
    const value = env[FORMER_ENV_VARS[key]!]?.trim();
    if (!value) continue;
    const error = settingValueError(key, value);
    if (error) {
      console.warn(`Not copying ${FORMER_ENV_VARS[key]}: ${error}`);
      continue;
    }
    settings.push({ key, value });
  }

  await prisma.siteSetting.createMany({ data: settings, skipDuplicates: true });
  return settings.map(setting => setting.key);
}
