import { sendMessageToChannel, setUserRole } from '../../bot/utils';
import { REST } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.spyOn(REST.prototype, 'post');
const put = vi.spyOn(REST.prototype, 'put');

const realEnv = { ...process.env };

const callDiscord = async () => {
  await sendMessageToChannel({
    channelId: '123456789012345678',
    messageData: { content: 'Hello', embeds: [] },
  });
  await setUserRole({ guildId: '1', userId: '2', roleId: '3' });
};

describe('Discord posting switch', () => {
  beforeEach(() => {
    post.mockReset().mockResolvedValue(undefined);
    put.mockReset().mockResolvedValue(undefined);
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
    },
  );

  it('posts and assigns roles in production with the switch on', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DISCORD_POSTING = 'on';

    await callDiscord();

    expect(post).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
  });
});
