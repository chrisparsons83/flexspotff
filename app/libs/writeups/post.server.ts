import type { WriteupMessage } from './compose.server';
import { composeWriteup } from './compose.server';
import { getWriteupFigures } from './figures.server';
import { NOT_SENT, WRITEUP_GAMES } from './games';
import { mayHaveEmoji, mentionedIds } from './text';
import {
  deleteChannelMessage,
  editChannelMessage,
  getServerEmojis,
  isMessageInDiscord,
  sendMessageToChannel,
} from '~/../bot/utils';
import { getSetting } from '~/models/siteSetting.server';
import type { Writeup, WriteupKey } from '~/models/writeup.server';
import {
  claimWriteup,
  getWriteup,
  markMessagesGone,
  releaseWriteup,
  updateWriteup,
  writeupNamedMembers,
  writeupStage,
} from '~/models/writeup.server';
import { isDiscordPostingOn } from '~/utils/discord-posting';

/** What is in the editor, saved or not. */
export type WriteupDraft = { text: string; includeBreakdown: boolean };

export type WriteupResult = { status: 'success' | 'error'; message: string };

const ok = (message: string): WriteupResult => ({
  status: 'success',
  message,
});
const refused = (message: string): WriteupResult => ({
  status: 'error',
  message,
});

const GONE =
  'The messages were deleted in Discord. Your text is saved, and you can post it again.';

const serverEmojis = async (text: string) =>
  mayHaveEmoji(text) ? getServerEmojis() : [];

/** Runs a change to a writeup while nobody else can make one. */
async function withWriteup(
  key: WriteupKey,
  change: (writeup: Writeup) => Promise<WriteupResult>,
): Promise<WriteupResult> {
  const writeup = await claimWriteup(key);
  if (!writeup) {
    return refused(
      'Someone else is saving or posting this writeup. Try again in a minute.',
    );
  }
  try {
    return await change(writeup);
  } finally {
    await releaseWriteup(writeup.id);
  }
}

/**
 * Makes Discord match a writeup's messages: edits the ones already sent, sends
 * the rest after them, and deletes any left over. Each change is recorded as it
 * happens, so a failure partway never loses track of a message, and running it
 * again carries on from there.
 *
 * Only new messages ping, and only `pingable` members nothing has pinged yet.
 */
async function syncMessages(
  writeup: Writeup,
  {
    channelId,
    messages,
    pingable,
  }: { channelId: string; messages: WriteupMessage[]; pingable: Set<string> },
): Promise<'synced' | 'gone'> {
  const messageIds = [...writeup.messageIds];
  const pinged = new Set(writeup.pingedDiscordIds);

  for (const [index, { content, embeds }] of messages.entries()) {
    const messageId = messageIds[index];
    if (messageId) {
      const edited = await editChannelMessage({
        channelId,
        messageId,
        messageData: { content, embeds, allowed_mentions: { parse: [] } },
      });
      if (edited === 'gone') {
        await updateWriteup(writeup.id, { messagesGone: true });
        return 'gone';
      }
      continue;
    }

    const users = mentionedIds(content).filter(
      id => pingable.has(id) && !pinged.has(id),
    );
    const sentId = await sendMessageToChannel({
      channelId,
      messageData: {
        content,
        embeds,
        allowed_mentions: { parse: [], users },
      },
    });
    if (!sentId) throw new Error('Discord did not say what it sent.');
    messageIds.push(sentId);
    users.forEach(id => pinged.add(id));
    await updateWriteup(writeup.id, {
      messageIds: [...messageIds],
      pingedDiscordIds: [...pinged],
    });
  }

  while (messageIds.length > messages.length) {
    await deleteChannelMessage({
      channelId,
      messageId: messageIds[messageIds.length - 1],
    });
    messageIds.pop();
    await updateWriteup(writeup.id, { messageIds: [...messageIds] });
  }
  return 'synced';
}

/**
 * A writeup as it stands, after asking Discord whether its messages are still
 * there, so the page can offer to post it again once they are deleted. When
 * Discord can't say, it is taken as it was last known.
 */
export async function getWriteupCheckedInDiscord(key: WriteupKey) {
  const writeup = await getWriteup(key);
  if (!writeup?.channelId || writeup.messagesGone) return writeup;
  const { channelId, messageIds } = writeup;
  try {
    const present = await Promise.all(
      messageIds.map(messageId => isMessageInDiscord({ channelId, messageId })),
    );
    if (present.every(Boolean) || !(await markMessagesGone(writeup))) {
      return writeup;
    }
    return { ...writeup, messagesGone: true };
  } catch (error) {
    console.error('Checking a writeup in Discord failed:', error);
    return writeup;
  }
}

/**
 * Saves what is in the editor. Once the writeup is posted this also updates its
 * messages in Discord, with fresh standings and without pinging anyone.
 */
export async function saveWriteup(
  key: WriteupKey,
  draft: WriteupDraft,
): Promise<WriteupResult> {
  return withWriteup(key, async writeup => {
    const stage = writeupStage(writeup);
    if (stage === 'skipped') {
      return refused('This writeup is skipped. Unskip it first.');
    }
    if (stage !== 'posted') {
      await updateWriteup(writeup.id, draft);
      return ok('Writeup saved.');
    }

    if (!isDiscordPostingOn() || !writeup.channelId) {
      return refused(
        'Discord posting is off, so the posted writeup was not changed.',
      );
    }
    if (!draft.text.trim()) return refused('A posted writeup needs some text.');
    const week = await getWriteupFigures(key);
    if (!week) return refused('This game has no such week any more.');

    try {
      const { messages, named, problems } = composeWriteup({
        ...draft,
        figures: week.figures,
        named: writeupNamedMembers(writeup),
        emojis: await serverEmojis(draft.text),
      });
      if (problems.length > 0) return refused(problems.join(' '));

      await updateWriteup(writeup.id, { ...draft, placeholders: named });
      const synced = await syncMessages(writeup, {
        channelId: writeup.channelId,
        messages,
        pingable: new Set(),
      });
      return synced === 'gone'
        ? refused(GONE)
        : ok('Writeup updated in Discord.');
    } catch (error) {
      console.error('Updating a writeup failed:', error);
      return refused(
        'Discord did not accept every change. Save again to finish updating it.',
      );
    }
  });
}

/**
 * Posts a writeup to its game's channel. Pressed again after a failure partway,
 * it sends only what is missing, and after the messages were deleted in Discord
 * it posts them afresh.
 */
export async function postWriteup(
  key: WriteupKey,
  draft: WriteupDraft,
  adminId: string,
): Promise<WriteupResult> {
  return withWriteup(key, async claimed => {
    let writeup = claimed;
    const stage = writeupStage(writeup);
    if (stage === 'skipped') {
      return refused('This writeup is skipped. Unskip it first.');
    }
    if (stage === 'posted') {
      return refused('This writeup has already been posted.');
    }

    // Saved before anything can refuse it, so the text is never lost.
    await updateWriteup(writeup.id, draft);

    if (!isDiscordPostingOn()) return refused(NOT_SENT.postingOff);
    if (!draft.text.trim()) return refused('Write something to post first.');
    const setChannel = await getSetting(WRITEUP_GAMES[key.game].channelSetting);
    if (!setChannel) return refused(NOT_SENT.noChannel(key.game));
    const week = await getWriteupFigures(key);
    if (!week) return refused('This game has no such week.');
    if (week.figures.notReady) return refused(week.figures.notReady);

    try {
      const { messages, named, problems, pingable } = composeWriteup({
        ...draft,
        figures: week.figures,
        named: writeupNamedMembers(writeup),
        emojis: await serverEmojis(draft.text),
      });
      if (problems.length > 0) return refused(problems.join(' '));

      if (stage === 'gone') {
        // Only some of them may have been deleted, so clear away the rest.
        for (const messageId of writeup.messageIds) {
          await deleteChannelMessage({
            channelId: writeup.channelId ?? setChannel,
            messageId,
          });
        }
        writeup = await updateWriteup(writeup.id, {
          state: 'DRAFT',
          messagesGone: false,
          messageIds: [],
          pingedDiscordIds: [],
        });
      }

      // The rest of a half-sent post goes where the first of it went.
      const channelId =
        (writeup.messageIds.length > 0 && writeup.channelId) || setChannel;
      await updateWriteup(writeup.id, { channelId, placeholders: named });
      const synced = await syncMessages(writeup, {
        channelId,
        messages,
        pingable,
      });
      if (synced === 'gone') return refused(GONE);

      await updateWriteup(writeup.id, {
        state: 'POSTED',
        postedAt: new Date(),
        postedById: adminId,
      });
      return ok('Writeup posted.');
    } catch (error) {
      console.error('Posting a writeup failed:', error);
      const sent = (await getWriteup(key))?.messageIds.length ?? 0;
      return refused(
        sent > 0
          ? 'Discord stopped partway, so only some of the writeup was posted. Post again to send the rest.'
          : 'Discord did not accept the writeup. Check the channel ID and that the bot can post there.',
      );
    }
  });
}

/**
 * Posts what is in the editor to the admin alerts channel, worked out the same
 * way as the real post. Nothing is saved and nobody is pinged, and it works
 * before the week is scored.
 */
export async function sendTestWriteup(
  key: WriteupKey,
  draft: WriteupDraft,
): Promise<WriteupResult> {
  if (!isDiscordPostingOn()) return refused(NOT_SENT.postingOff);
  const channelId = await getSetting('adminAlertsChannelId');
  if (!channelId) return refused(NOT_SENT.noAlertsChannel);
  const [week, writeup] = await Promise.all([
    getWriteupFigures(key),
    getWriteup(key),
  ]);
  if (!week) return refused('This game has no such week.');

  try {
    const { messages } = composeWriteup({
      ...draft,
      figures: week.figures,
      named: writeupNamedMembers(writeup),
      emojis: await serverEmojis(draft.text),
    });
    if (messages.length === 0) {
      return refused('There is nothing to send yet: no text and no scores.');
    }
    for (const { content, embeds } of messages) {
      await sendMessageToChannel({
        channelId,
        messageData: { content, embeds, allowed_mentions: { parse: [] } },
      });
    }
    return ok('Test sent to the admin alerts channel.');
  } catch (error) {
    console.error('Sending a test writeup failed:', error);
    return refused('Discord did not accept the test.');
  }
}

/**
 * Marks a week as not getting a writeup, or takes that back. Skipping saves what
 * is in the editor, so it is still there if the week is unskipped.
 */
export async function setWriteupSkipped(
  key: WriteupKey,
  skipped: boolean,
  draft?: WriteupDraft,
): Promise<WriteupResult> {
  return withWriteup(key, async writeup => {
    const stage = writeupStage(writeup);
    if (stage === 'posted' || stage === 'partlyPosted') {
      return refused('This writeup has been posted, so it cannot be skipped.');
    }
    await updateWriteup(writeup.id, {
      ...draft,
      state: skipped ? 'SKIPPED' : 'DRAFT',
    });
    return ok(skipped ? 'Writeup skipped.' : 'Writeup no longer skipped.');
  });
}
