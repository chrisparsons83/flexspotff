import * as botUtils from '../../../bot/utils';
import type { StandingsRow, WeeklyFigures } from './figures';
import * as figuresModule from './figures.server';
import {
  getWriteupCheckedInDiscord,
  postWriteup,
  saveWriteup,
  sendTestWriteup,
  setWriteupSkipped,
} from './post.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import { getWriteup } from '~/models/writeup.server';
import * as discordPosting from '~/utils/discord-posting';
import { truncateDB } from '~/utils/vitest';

vi.mock('../../../bot/utils');
vi.mock('./figures.server');
vi.mock('~/utils/discord-posting');

const CHANNEL = '300000000000000001';
const ALERTS = '300000000000000002';
const KEY = { game: 'QB_STREAMING', year: 2026, week: 14 } as const;

const id = (n: number) => `10000000000000000${n}`;
const row = (n: number, rank: number, score = 10): StandingsRow => ({
  userId: `user-${n}`,
  discordId: id(n),
  name: `Member ${n}`,
  username: null,
  rank,
  score,
  label: `${score}`,
});

const setFigures = (overrides: Partial<WeeklyFigures> = {}) => {
  const results = overrides.results ?? [row(1, 1, 40), row(2, 2, 30)];
  vi.mocked(figuresModule.getWriteupFigures).mockResolvedValue({
    picks: null,
    figures: {
      ...KEY,
      notReady: null,
      overall: [{ ...row(3, 1, 400), previousRank: 1 }],
      breakdown: {
        kind: 'teams',
        rows: [
          { key: 'a', team: 'Bears', pickers: 1, result: 'Won', tone: null },
        ],
      },
      ...overrides,
      results,
    },
  });
};

/** Two messages' worth of text, with `first` in one and `last` in the other. */
const longText = (first: string, last: string) =>
  `${first}\n${'x'.repeat(1900)}\n${'y'.repeat(100)} ${last}`;

const draft = (text: string, includeBreakdown = true) => ({
  text,
  includeBreakdown,
});
const post = (text: string) => postWriteup(KEY, draft(text), 'admin');
const save = (text: string) => saveWriteup(KEY, draft(text));

const sent = () =>
  vi
    .mocked(botUtils.sendMessageToChannel)
    .mock.calls.map(([{ channelId, messageData }]) => ({
      channelId,
      content: messageData.content,
      embeds: messageData.embeds.length,
      mentions: messageData.allowed_mentions,
    }));
const edits = () =>
  vi
    .mocked(botUtils.editChannelMessage)
    .mock.calls.map(([{ messageId, messageData }]) => ({
      messageId,
      content: messageData.content,
      embeds: messageData.embeds.length,
      mentions: messageData.allowed_mentions,
    }));

describe('writeup posting', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await truncateDB();
    await prisma.user.create({
      data: {
        id: 'admin',
        discordId: id(9),
        discordName: 'The Admin',
        discordAvatar: '',
        discordRoles: [],
        handle: 'admin',
      },
    });
    await prisma.siteSetting.createMany({
      data: [
        { key: 'qbStreamingChannelId', value: CHANNEL, updatedAt: new Date() },
        { key: 'adminAlertsChannelId', value: ALERTS, updatedAt: new Date() },
      ],
    });
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(true);
    let next = 1;
    vi.mocked(botUtils.sendMessageToChannel).mockImplementation(
      async () => `message-${next++}`,
    );
    vi.mocked(botUtils.editChannelMessage).mockResolvedValue('edited');
    vi.mocked(botUtils.isMessageInDiscord).mockResolvedValue(true);
    vi.mocked(botUtils.getServerEmojis).mockResolvedValue([
      { id: '77', name: 'nfl', animated: false },
    ]);
    setFigures();
  });

  describe('posting', () => {
    it('sends the text with the embeds under it, and records who posted', async () => {
      expect(await post('{winner} wins :nfl:')).toEqual({
        status: 'success',
        message: 'Writeup posted.',
      });

      expect(sent()).toEqual([
        {
          channelId: CHANNEL,
          content: `**Week 14**\n<@${id(1)}> wins <:nfl:77>`,
          embeds: 3,
          mentions: { parse: [], users: [id(1)] },
        },
      ]);
      expect(await getWriteup(KEY)).toMatchObject({
        state: 'POSTED',
        messageIds: ['message-1'],
        channelId: CHANNEL,
        postedBy: { discordName: 'The Admin' },
      });
    });

    it('saves the text without the week title', async () => {
      await post('{winner} wins');

      expect((await getWriteup(KEY))?.text).toBe('{winner} wins');
    });

    it('pings a member once when the text splits', async () => {
      await post(longText('{winner} @everyone', `<@${id(1)}> and {leader}`));

      expect(sent().map(message => message.mentions)).toEqual([
        { parse: [], users: [id(1)] },
        { parse: [], users: [id(3)] },
      ]);
      expect(sent().map(message => message.embeds)).toEqual([0, 3]);
    });

    it('names six tied winners and pings none of them', async () => {
      setFigures({ results: [1, 2, 3, 4, 5, 6].map(n => row(n, 1)) });
      await post('{winner}');

      expect(sent()[0].content).toContain(`<@${id(6)}>`);
      expect(sent()[0].mentions).toEqual({ parse: [], users: [] });
    });

    it('leaves the breakdown out when asked to', async () => {
      await postWriteup(KEY, draft('Hi', false), 'admin');

      expect(sent()[0].embeds).toBe(2);
    });

    it('refuses a week that is not scored, but keeps the draft', async () => {
      setFigures({ notReady: 'Week 14 has not been scored yet.' });

      expect(await post('Early')).toEqual({
        status: 'error',
        message: 'Week 14 has not been scored yet.',
      });
      expect(sent()).toEqual([]);
      expect(await getWriteup(KEY)).toMatchObject({
        state: 'DRAFT',
        text: 'Early',
      });
    });

    it('refuses a placeholder with nobody to name', async () => {
      setFigures({ results: [] });

      expect((await post('{winner}')).message).toContain(
        '{winner} has nobody to name',
      );
      expect(sent()).toEqual([]);
    });

    it('refuses a game with no channel', async () => {
      await prisma.siteSetting.delete({
        where: { key: 'qbStreamingChannelId' },
      });

      expect((await post('Hi')).message).toContain('No channel is set');
      expect(sent()).toEqual([]);
    });

    it('refuses empty text, week title or not', async () => {
      expect((await post(' \n ')).message).toBe(
        'Write something to post first.',
      );
      expect(sent()).toEqual([]);
    });

    it('never posts twice', async () => {
      await post('Hi');

      expect((await post('Hi')).status).toBe('error');
      expect(sent()).toHaveLength(1);
    });

    it('refuses while someone else is posting it', async () => {
      const results = await Promise.all([post('Hi'), post('Hi')]);

      expect(
        results.filter(result => result.status === 'success'),
      ).toHaveLength(1);
      expect(sent()).toHaveLength(1);
    });
  });

  describe('retrying after a failure partway', () => {
    const text = longText('{winner}', `{winner} and {leader}`);

    beforeEach(async () => {
      vi.mocked(botUtils.sendMessageToChannel)
        .mockResolvedValueOnce('message-a')
        .mockRejectedValueOnce(new Error('Discord is down'));
      const result = await post(text);
      expect(result.message).toContain('Post again to send the rest');
    });

    it('sends only what is missing', async () => {
      expect(await getWriteup(KEY)).toMatchObject({
        state: 'DRAFT',
        messageIds: ['message-a'],
      });
      vi.mocked(botUtils.sendMessageToChannel).mockClear();

      expect((await post(text)).status).toBe('success');
      expect(sent()).toHaveLength(1);
      // The winner was pinged by the first message.
      expect(sent()[0].mentions).toEqual({ parse: [], users: [id(3)] });
      expect(await getWriteup(KEY)).toMatchObject({
        state: 'POSTED',
        messageIds: ['message-a', 'message-1'],
      });
    });

    it('cannot be skipped', async () => {
      expect((await setWriteupSkipped(KEY, true)).status).toBe('error');
    });
  });

  describe('editing a posted writeup', () => {
    it('updates the same message, with fresh scores and no pings', async () => {
      await post('{winner} wins');
      // A correction hands the week to someone else.
      setFigures({ results: [row(2, 1, 50), row(1, 2, 40)] });

      expect((await save('{winner} won! {leader} leads')).status).toBe(
        'success',
      );
      expect(sent()).toHaveLength(1);
      expect(edits()).toEqual([
        {
          messageId: 'message-1',
          content: `**Week 14**\n<@${id(1)}> won! <@${id(3)}> leads`,
          embeds: 3,
          mentions: { parse: [] },
        },
      ]);
      const [{ messageData }] = vi.mocked(botUtils.editChannelMessage).mock
        .calls[0];
      expect(messageData.embeds[0].data.description).toContain(
        `**1** <@${id(2)}> — 50`,
      );
    });

    it('refuses to empty it, leaving the messages alone', async () => {
      await post('Hi');

      expect((await save(' \n ')).message).toBe(
        'A posted writeup needs some text.',
      );
      expect(edits()).toEqual([]);
      expect((await getWriteup(KEY))?.text).toBe('Hi');
    });

    it('adds messages at the end and moves the embeds to the last', async () => {
      await post('Short');
      await save(longText('Longer', `<@${id(1)}>`));

      expect(edits().map(edit => edit.embeds)).toEqual([0]);
      expect(sent()[1]).toMatchObject({
        embeds: 3,
        mentions: { parse: [], users: [] },
      });
      expect((await getWriteup(KEY))?.messageIds).toEqual([
        'message-1',
        'message-2',
      ]);
    });

    it('deletes the messages it no longer needs', async () => {
      await post(longText('Long', 'end'));
      await save('Short');

      expect(edits()).toHaveLength(1);
      expect(botUtils.deleteChannelMessage).toHaveBeenCalledWith({
        channelId: CHANNEL,
        messageId: 'message-2',
      });
      expect((await getWriteup(KEY))?.messageIds).toEqual(['message-1']);
    });

    it('edits where it was posted, whatever the channel is now', async () => {
      await post('Hi');
      await prisma.siteSetting.update({
        where: { key: 'qbStreamingChannelId' },
        data: { value: '300000000000000003' },
      });
      await save('Hi again');

      expect(
        vi.mocked(botUtils.editChannelMessage).mock.calls[0][0].channelId,
      ).toBe(CHANNEL);
    });

    it('offers to post again once the messages are deleted', async () => {
      await post('{winner}');
      vi.mocked(botUtils.editChannelMessage).mockResolvedValue('gone');

      expect((await save('{winner}!')).message).toContain('deleted in Discord');
      expect(await getWriteup(KEY)).toMatchObject({
        messagesGone: true,
        text: '{winner}!',
      });

      setFigures({ results: [row(2, 1, 50)] });
      expect((await post('{winner}!')).status).toBe('success');
      // A new post, so it names and pings whoever is ahead now.
      expect(sent()[1]).toMatchObject({
        content: `**Week 14**\n<@${id(2)}>!`,
        mentions: { parse: [], users: [id(2)] },
      });
      expect(await getWriteup(KEY)).toMatchObject({
        state: 'POSTED',
        messagesGone: false,
        messageIds: ['message-2'],
      });
    });
  });

  describe('opening a writeup whose messages may be deleted', () => {
    beforeEach(async () => {
      await post(longText('Long', 'end'));
    });

    it('notices when any of them is gone, and can post it again', async () => {
      expect((await getWriteupCheckedInDiscord(KEY))?.messagesGone).toBe(false);

      vi.mocked(botUtils.isMessageInDiscord).mockImplementation(
        async ({ messageId }) => messageId !== 'message-2',
      );
      expect((await getWriteupCheckedInDiscord(KEY))?.messagesGone).toBe(true);
      expect((await post('Again')).status).toBe('success');
      expect((await getWriteup(KEY))?.messageIds).toEqual(['message-3']);
    });

    it('can be skipped instead once it is gone', async () => {
      vi.mocked(botUtils.isMessageInDiscord).mockResolvedValue(false);
      await getWriteupCheckedInDiscord(KEY);

      expect((await setWriteupSkipped(KEY, true)).status).toBe('success');
      await setWriteupSkipped(KEY, false);
      expect((await post('Again')).status).toBe('success');
      expect((await getWriteup(KEY))?.messageIds).toEqual(['message-3']);
    });

    it('leaves it as it was when Discord cannot say', async () => {
      vi.mocked(botUtils.isMessageInDiscord).mockRejectedValue(
        new Error('Discord is down'),
      );
      expect((await getWriteupCheckedInDiscord(KEY))?.messagesGone).toBe(false);
    });

    it('leaves it alone while it is being sent', async () => {
      vi.mocked(botUtils.isMessageInDiscord).mockResolvedValue(false);
      await prisma.writeup.updateMany({
        data: { sendingUntil: new Date(Date.now() + 60_000) },
      });
      expect((await getWriteupCheckedInDiscord(KEY))?.messagesGone).toBe(false);
    });
  });

  describe('Send Test', () => {
    it('posts the same messages to the admin channel and pings nobody', async () => {
      const text = longText('{winner} :nfl:', 'end');
      expect((await sendTestWriteup(KEY, draft(text))).status).toBe('success');
      const test = sent();
      expect(await getWriteup(KEY)).toBeNull();

      vi.mocked(botUtils.sendMessageToChannel).mockClear();
      await post(text);
      const real = sent();

      const body = ({ content, embeds }: (typeof test)[number]) => ({
        content,
        embeds,
      });
      expect(test.map(body)).toEqual(real.map(body));
      for (const message of test) {
        expect(message.channelId).toBe(ALERTS);
        expect(message.mentions).toEqual({ parse: [] });
      }
    });

    it('works before the week is scored, leaving placeholders as typed', async () => {
      setFigures({ notReady: 'Not yet.', results: [], overall: [] });
      await sendTestWriteup(KEY, draft('{winner} and {leader}', false));

      expect(sent()).toMatchObject([
        { content: '**Week 14**\n{winner} and {leader}', embeds: 0 },
      ]);
    });

    it('sends only the standings for empty text, with no week title', async () => {
      await sendTestWriteup(KEY, draft(' \n '));

      expect(sent()).toMatchObject([{ content: '', embeds: 3 }]);
    });

    it('is refused with empty text and no standings', async () => {
      setFigures({ notReady: 'Not yet.', results: [], overall: [] });

      expect((await sendTestWriteup(KEY, draft(' \n ', false))).message).toBe(
        'There is nothing to send yet: no text and no scores.',
      );
      expect(sent()).toEqual([]);
    });

    it('is refused with no admin channel set', async () => {
      await prisma.siteSetting.delete({
        where: { key: 'adminAlertsChannelId' },
      });

      expect((await sendTestWriteup(KEY, draft('Hi'))).message).toContain(
        'No admin alerts channel',
      );
    });
  });

  it('does nothing in Discord while posting is off', async () => {
    await post('Hi');
    vi.mocked(botUtils.sendMessageToChannel).mockClear();
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(false);

    for (const result of [
      await save('Changed'),
      await sendTestWriteup(KEY, draft('Hi')),
      await postWriteup({ ...KEY, week: 13 }, draft('Hi'), 'admin'),
    ]) {
      expect(result.status).toBe('error');
    }
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
    expect(botUtils.editChannelMessage).not.toHaveBeenCalled();
    expect(botUtils.deleteChannelMessage).not.toHaveBeenCalled();
    expect((await getWriteup(KEY))?.text).toBe('Hi');
  });

  it('skips and unskips a week', async () => {
    await setWriteupSkipped(KEY, true, draft('Not saved yet'));
    expect((await getWriteup(KEY))?.state).toBe('SKIPPED');
    expect((await post('Hi')).status).toBe('error');

    await setWriteupSkipped(KEY, false);
    expect(await getWriteup(KEY)).toMatchObject({
      state: 'DRAFT',
      text: 'Not saved yet',
    });
    expect((await post('Hi')).status).toBe('success');
    expect((await setWriteupSkipped(KEY, true)).status).toBe('error');
  });
});
