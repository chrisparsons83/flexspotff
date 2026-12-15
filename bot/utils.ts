import { getCommandsFromLocal } from './client';
import { applicationCommands } from './types/Command';
import type { EmbedBuilder } from 'discord.js';
import { REST, Routes } from 'discord.js';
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

interface SendMessageProps {
  channelId: string;
  messageData: {
    content?: string;
    embeds: EmbedBuilder[];
    /**
     * Passed straight through to Discord. `{ parse: [] }` stops every mention in
     * the message from notifying, which is what the waiver report wants; leaving
     * it off keeps Discord's default, which the omni scoring post relies on to
     * actually ping people.
     */
    allowed_mentions?: { parse: string[] };
  };
}
/** Does nothing while Discord posting is off. */
export const sendMessageToChannel = async ({
  channelId,
  messageData,
}: SendMessageProps) => {
  if (!isDiscordPostingOn()) {
    console.warn('Discord posting is off, so no message was sent');
    return;
  }

  try {
    await rest.post(Routes.channelMessages(channelId), {
      body: { ...messageData },
    });
  } catch (error) {
    console.error('Error sending message:', error);
    throw error;
  }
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
