import { buildWriteupEmbeds } from './embeds.server';
import type { WriteupFigures } from './figures';
import { resolvePlaceholder } from './figures';
import type { NamedMembers } from './text';
import {
  convertEmoji,
  fillPlaceholders,
  pingableIds,
  PLACEHOLDERS,
  usesPlaceholder,
  withWeekTitle,
} from './text';
import type { EmbedBuilder } from 'discord.js';
import type { ServerEmoji } from '~/../bot/utils';
import {
  DISCORD_MESSAGE_LIMIT,
  splitDiscordMessage,
} from '~/libs/admin-alerts';
import { chunkEmbedsForMessages } from '~/libs/waiver-report.server';

export type WriteupMessage = { content: string; embeds: EmbedBuilder[] };

type ComposeArgs = {
  text: string;
  includeBreakdown: boolean;
  figures: WriteupFigures;
  /** Whom the placeholders already named, which a correction never changes. */
  named?: NamedMembers;
  emojis: ServerEmoji[];
};

/**
 * Works out a writeup's Discord messages, in order: the text, split if it is
 * too long for one, with the embeds under the last of it. Posts, edits and
 * tests all come through here, so a test shows what a post will send.
 */
export function composeWriteup({
  text,
  includeBreakdown,
  figures,
  named: alreadyNamed = {},
  emojis,
}: ComposeArgs) {
  const named: NamedMembers = { ...alreadyNamed };
  const problems: string[] = [];
  for (const placeholder of PLACEHOLDERS) {
    if (named[placeholder] || !usesPlaceholder(text, placeholder)) continue;
    const resolved = resolvePlaceholder(figures, placeholder);
    if ('members' in resolved) named[placeholder] = resolved.members;
    else problems.push(resolved.reason);
  }

  // The title goes in before the split, so it counts toward the limit. Emoji
  // come next, so a member's name is never read as one.
  const contents = splitDiscordMessage(
    fillPlaceholders(
      convertEmoji(withWeekTitle(text, figures.week), emojis),
      named,
    ),
    DISCORD_MESSAGE_LIMIT,
    { titled: true },
  );
  const messages: WriteupMessage[] = contents.map(content => ({
    content,
    embeds: [],
  }));
  const [first, ...overflow] = chunkEmbedsForMessages(
    buildWriteupEmbeds(figures, { includeBreakdown }),
  );
  if (first) {
    if (messages.length === 0) messages.push({ content: '', embeds: [] });
    messages[messages.length - 1].embeds = first;
  }
  messages.push(...overflow.map(embeds => ({ content: '', embeds })));

  return {
    messages,
    named,
    /** Why the writeup can't be posted: placeholders with nobody to name. */
    problems,
    pingable: pingableIds(text, named),
  };
}
