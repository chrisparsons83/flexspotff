import {
  deleteChannelMessage,
  editChannelMessage,
  isMessageInDiscord,
  sendMessageToChannel,
  setUserRole,
} from '../../bot/utils';
import { DiscordAPIError, REST } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.spyOn(REST.prototype, 'get');
const post = vi.spyOn(REST.prototype, 'post');
const put = vi.spyOn(REST.prototype, 'put');
const patch = vi.spyOn(REST.prototype, 'patch');
const remove = vi.spyOn(REST.prototype, 'delete');

const realEnv = { ...process.env };

const callDiscord = async () => {
  await sendMessageToChannel({
    channelId: '123456789012345678',
    messageData: { content: 'Hello', embeds: [] },
  });
  await setUserRole({ guildId: '1', userId: '2', roleId: '3' });
  await editChannelMessage({
    channelId: '123456789012345678',
    messageId: '4',
    messageData: { content: 'Hello again', embeds: [] },
  });
  await deleteChannelMessage({
    channelId: '123456789012345678',
    messageId: '4',
  });
};

const apiError = (code: number) =>
  new DiscordAPIError(
    { code, message: 'No' },
    code,
    404,
    'PATCH',
    'https://discord.com',
    {},
  );

describe('Discord posting switch', () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(undefined);
    post.mockReset().mockResolvedValue(undefined);
    put.mockReset().mockResolvedValue(undefined);
    patch.mockReset().mockResolvedValue(undefined);
    remove.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...realEnv };
  });

  it.each([
    ['production', undefined],
    ['production', 'off'],
    // Turning the switch on is not enough outside production, so a production
    // .env copied to a dev machine still can't post.
    ['development', 'on'],
    ['test', 'on'],
  ] as const)(
    'makes no Discord calls with NODE_ENV=%s and %s',
    async (env, posting) => {
      process.env.NODE_ENV = env;
      if (posting) process.env.DISCORD_POSTING = posting;
      else delete process.env.DISCORD_POSTING;

      await callDiscord();

      expect(post).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    },
  );

  it('posts and assigns roles in production with the switch on', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DISCORD_POSTING = 'on';

    await callDiscord();

    expect(post).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  describe('messages', () => {
    const at = { channelId: '123456789012345678', messageId: '4' };
    const messageData = { content: 'Hello', embeds: [] };

    beforeEach(() => {
      process.env.NODE_ENV = 'production';
      process.env.DISCORD_POSTING = 'on';
    });

    it('returns the ID of the message it sent', async () => {
      post.mockResolvedValue({ id: '987' });

      expect(
        await sendMessageToChannel({ channelId: at.channelId, messageData }),
      ).toBe('987');
    });

    it('says when an edited message is no longer in Discord', async () => {
      expect(await editChannelMessage({ ...at, messageData })).toBe('edited');

      // Unknown Message, then Unknown Channel.
      for (const code of [10008, 10003]) {
        patch.mockRejectedValueOnce(apiError(code));
        expect(await editChannelMessage({ ...at, messageData })).toBe('gone');
      }
    });

    it('throws when an edit fails for any other reason', async () => {
      patch.mockRejectedValueOnce(apiError(50001));

      await expect(
        editChannelMessage({ ...at, messageData }),
      ).rejects.toBeInstanceOf(DiscordAPIError);
    });

    it('says whether a message is still in Discord', async () => {
      expect(await isMessageInDiscord(at)).toBe(true);

      get.mockRejectedValueOnce(apiError(10008));
      expect(await isMessageInDiscord(at)).toBe(false);

      get.mockRejectedValueOnce(apiError(50001));
      await expect(isMessageInDiscord(at)).rejects.toBeInstanceOf(
        DiscordAPIError,
      );
    });

    it('counts a message already gone as deleted', async () => {
      remove.mockRejectedValueOnce(apiError(10008));

      await expect(deleteChannelMessage(at)).resolves.toBeUndefined();
    });
  });
});
