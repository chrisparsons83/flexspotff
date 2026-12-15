import * as botUtils from '../../bot/utils';
import { action } from './admin.season.$id.sorting';
import type { ActionFunctionArgs } from '@remix-run/node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as draftSlotModel from '~/models/draftSlot.server';
import * as preferenceModel from '~/models/draftSlotPreference.server';
import * as seasonModel from '~/models/season.server';
import * as settingModel from '~/models/siteSetting.server';
import * as discordPosting from '~/utils/discord-posting';

vi.mock('~/services/auth.server', () => ({
  authenticator: { isAuthenticated: vi.fn() },
  requireAdmin: vi.fn(),
}));
vi.mock('../../bot/utils');
vi.mock('~/models/draftSlot.server');
vi.mock('~/models/draftSlotPreference.server');
vi.mock('~/models/league.server');
vi.mock('~/models/registration.server');
vi.mock('~/models/season.server');
vi.mock('~/models/siteSetting.server');
vi.mock('~/utils/discord-posting');
vi.mock('~/db.server', () => ({ prisma: {} }));

const CHANNEL = '123456789012345678';

const players = (prefix: string) =>
  Array.from({ length: 12 }, (_, index) => ({
    id: `${prefix}-${index}`,
    discordName: `${prefix} ${index}`,
    discordId: `${prefix}-discord-${index}`,
  }));

const announce = async () => {
  const body = new FormData();
  body.set('actionType', 'sendAnnouncement');
  body.set(
    'announcementData',
    JSON.stringify({
      groups: [
        {
          leagueId: 'league-dragon',
          leagueName: 'Dragon',
          draftSlot: {
            id: 'slot-1',
            draftDateTime: '2026-08-30T17:00:00.000Z',
            season: 2026,
          },
          players: players('dragon'),
        },
      ],
      champions: players('champion'),
    }),
  );
  const response = await action({
    request: new Request('http://localhost/admin/season/s1/sorting', {
      method: 'POST',
      body,
    }),
    params: { id: 's1' },
    context: {},
  } as ActionFunctionArgs);
  return JSON.stringify(await response.json());
};

describe('announcing draft groups', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.mocked(seasonModel.getSeasonById).mockResolvedValue({
      id: 's1',
      year: 2026,
    } as never);
    vi.mocked(draftSlotModel.getDraftSlotsBySeason).mockResolvedValue([]);
    vi.mocked(preferenceModel.getDraftSlotPreferencesByUser).mockResolvedValue(
      new Map(),
    );
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(true);
    vi.mocked(settingModel.getSetting).mockResolvedValue(CHANNEL);
    vi.mocked(settingModel.getLeagueSettings).mockResolvedValue({
      dragon: 'role-dragon',
      champions: 'role-champions',
    });
  });

  it('posts to the announcements channel and gives each league its role', async () => {
    expect(await announce()).toContain('all 24 roles assigned');

    expect(
      vi.mocked(botUtils.sendMessageToChannel).mock.calls[0][0].channelId,
    ).toBe(CHANNEL);
    const roles = vi
      .mocked(botUtils.setUserRole)
      .mock.calls.map(([call]) => call.roleId);
    expect(roles.filter(role => role === 'role-dragon')).toHaveLength(12);
    expect(roles.filter(role => role === 'role-champions')).toHaveLength(12);
  });

  it('announces nothing when no channel is set', async () => {
    vi.mocked(settingModel.getSetting).mockResolvedValue(null);

    expect(await announce()).toContain('No league announcements channel');
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
    expect(botUtils.setUserRole).not.toHaveBeenCalled();
  });

  it('reports the players of a league with no role set', async () => {
    vi.mocked(settingModel.getLeagueSettings).mockResolvedValue({
      champions: 'role-champions',
    });

    const result = await announce();
    expect(result).toContain('12 of 24 roles assigned');
    expect(result).toContain('No role is set for Dragon');
    expect(botUtils.setUserRole).toHaveBeenCalledTimes(12);
  });

  it('does not claim success while Discord posting is off', async () => {
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(false);

    const result = await announce();
    expect(result).toContain('Discord posting is off');
    expect(result).not.toContain('success');
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
    expect(botUtils.setUserRole).not.toHaveBeenCalled();
  });
});
