import * as botUtils from '../../bot/utils';
import { postAdminAlert } from './admin-alerts.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as settingModel from '~/models/siteSetting.server';
import * as discordPosting from '~/utils/discord-posting';

vi.mock('../../bot/utils');
vi.mock('~/models/siteSetting.server');
vi.mock('~/utils/discord-posting');

const CHANNEL = '123456789012345678';

describe('postAdminAlert', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(true);
  });

  it('posts to the saved channel', async () => {
    vi.mocked(settingModel.getSetting).mockResolvedValue(CHANNEL);

    expect(await postAdminAlert('Week opened')).toEqual({
      status: 'posted',
      messages: 1,
    });
    expect(
      vi.mocked(botUtils.sendMessageToChannel).mock.calls[0][0].channelId,
    ).toBe(CHANNEL);
  });

  it('skips when no channel is set', async () => {
    vi.mocked(settingModel.getSetting).mockResolvedValue(null);

    expect((await postAdminAlert('Week opened')).status).toBe('skipped');
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
  });

  it('says it skipped, rather than posted, while posting is off', async () => {
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(false);

    expect(await postAdminAlert('Week opened', CHANNEL)).toEqual({
      status: 'skipped',
      reason: 'Discord posting is off',
    });
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
  });
});
