import { getCommandsFromLocal } from './client';
import { applicationCommands } from './types/Command';
import type { EmbedBuilder } from 'discord.js';
import { DiscordAPIError, REST, Routes } from 'discord.js';
import { SERVER_DISCORD_ID } from '~/utils/constants';
import { isDiscordPostingOn } from '~/utils/discord-posting';
import { envSchema } from '~/utils/helpers';

const env = envSchema.parse(process.env);

// A single shared client. @discordjs/rest tracks rate-limit buckets and queues
// requests per instance, so constructing one per call would defeat that and
// leave callers to invent their own throttling.
const rest = new REST({ version: '10' }).setToken(env.DISCORD_BOT_TOKEN);

export interface DeleteCommandsProps {
  guildId?: string;
  commandId: string;
}
export const deleteCommand = async ({
  guildId,
  commandId,
}: DeleteCommandsProps) => {
  try {
    if (guildId) {
      await rest.delete(
        `${Routes.applicationGuildCommands(
          env.DISCORD_CLIENT_ID,
          guildId,
        )}/${commandId}`,
      );
    } else {
      await rest.delete(
        `${Routes.applicationCommands(env.DISCORD_CLIENT_ID)}/${commandId}`,
      );
    }
  } catch (error) {
    console.error(error);
  }
};

interface DeployCommandsProps {
  guildId: string;
}
export const deployCommands = async (props: DeployCommandsProps | null) => {
  const localCommands = await getCommandsFromLocal();

  try {
    if (props) {
      await rest.put(
        Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, props.guildId),
        {
          body: [...localCommands.values()].map(command => command.data),
        },
      );
    } else {
      await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), {
        body: [...localCommands.values()].map(command => command.data),
      });
    }

    console.log('Successfully reloaded application (/) commands.');
  } catch (error) {
    console.error(error);
  }
};

interface GetCommandsProps {
  guildId: string;
}
export const getCommands = async (props: GetCommandsProps | null) => {
  try {
    const commands = props
      ? applicationCommands.parse(
          await rest.get(
            Routes.applicationGuildCommands(
              env.DISCORD_CLIENT_ID,
              props.guildId,
            ),
          ),
        )
      : applicationCommands.parse(
          await rest.get(Routes.applicationCommands(env.DISCORD_CLIENT_ID)),
        );

    return commands;
  } catch (error) {
    console.error(error);
  }
};

interface MessageData {
  content?: string;
  embeds: EmbedBuilder[];
  /**
   * Passed straight through to Discord. `{ parse: [] }` stops every mention in
   * the message from notifying, which is what the waiver report wants, and
   * `users` beside it lets through only the Discord IDs listed, which is what a
   * writeup wants. Leaving it off keeps Discord's default, which the omni
   * scoring post relies on to actually ping people.
   */
  allowed_mentions?: { parse: string[]; users?: string[] };
}

interface SendMessageProps {
  channelId: string;
  messageData: MessageData;
}
/**
 * Returns the ID of the message sent. Does nothing while Discord posting is
 * off, and returns null.
 */
export const sendMessageToChannel = async ({
  channelId,
  messageData,
}: SendMessageProps): Promise<string | null> => {
  if (!isDiscordPostingOn()) {
    console.warn('Discord posting is off, so no message was sent');
    return null;
  }

  try {
    const message = (await rest.post(Routes.channelMessages(channelId), {
      body: { ...messageData },
    })) as { id: string } | undefined;
    return message?.id ?? null;
  } catch (error) {
    console.error('Error sending message:', error);
    throw error;
  }
};

/** Discord's codes for a message, or the whole channel, that is not there. */
const GONE_CODES: (number | string)[] = [10008, 10003];

const isGone = (error: unknown) =>
  error instanceof DiscordAPIError && GONE_CODES.includes(error.code);

interface MessageLocation {
  channelId: string;
  messageId: string;
}

/**
 * Replaces a message's text and embeds. Says when the message has been deleted
 * in Discord rather than throwing, since the caller can post it again. Does
 * nothing while Discord posting is off.
 */
export const editChannelMessage = async ({
  channelId,
  messageId,
  messageData,
}: MessageLocation & { messageData: MessageData }): Promise<
  'edited' | 'gone' | 'off'
> => {
  if (!isDiscordPostingOn()) {
    console.warn('Discord posting is off, so no message was edited');
    return 'off';
  }

  try {
    await rest.patch(Routes.channelMessage(channelId, messageId), {
      body: { ...messageData },
    });
    return 'edited';
  } catch (error) {
    if (isGone(error)) return 'gone';
    console.error('Error editing message:', error);
    throw error;
  }
};

/**
 * Whether a message is still in Discord. Takes it that it is while Discord
 * posting is off, without asking.
 */
export const isMessageInDiscord = async ({
  channelId,
  messageId,
}: MessageLocation): Promise<boolean> => {
  if (!isDiscordPostingOn()) return true;

  try {
    await rest.get(Routes.channelMessage(channelId, messageId));
    return true;
  } catch (error) {
    if (isGone(error)) return false;
    console.error('Error looking up message:', error);
    throw error;
  }
};

/**
 * Deletes a message. One already gone counts as deleted. Does nothing while
 * Discord posting is off.
 */
export const deleteChannelMessage = async ({
  channelId,
  messageId,
}: MessageLocation) => {
  if (!isDiscordPostingOn()) {
    console.warn('Discord posting is off, so no message was deleted');
    return;
  }

  try {
    await rest.delete(Routes.channelMessage(channelId, messageId));
  } catch (error) {
    if (isGone(error)) return;
    console.error('Error deleting message:', error);
    throw error;
  }
};

export type ServerEmoji = { id: string; name: string; animated: boolean };

/** The Discord server's custom emoji that can be used right now. */
export const getServerEmojis = async (): Promise<ServerEmoji[]> => {
  const emojis = (await rest.get(Routes.guildEmojis(SERVER_DISCORD_ID))) as {
    id: string | null;
    name: string | null;
    animated?: boolean;
    available?: boolean;
  }[];
  return emojis.flatMap(({ id, name, animated, available }) =>
    id && name && available !== false
      ? [{ id, name, animated: animated ?? false }]
      : [],
  );
};

interface SetUserRoleProps {
  guildId: string;
  userId: string;
  roleId: string;
}

/** Does nothing while Discord posting is off. */
export const setUserRole = async ({
  guildId,
  userId,
  roleId,
}: SetUserRoleProps) => {
  if (!isDiscordPostingOn()) {
    console.warn('Discord posting is off, so no role was assigned');
    return;
  }

  try {
    await rest.put(Routes.guildMemberRole(guildId, userId, roleId));
    console.log(
      `Successfully assigned role ${roleId} to user ${userId} in guild ${guildId}`,
    );
  } catch (error) {
    console.error('Error setting user role:', error);
    throw error;
  }
};
