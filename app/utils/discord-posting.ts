/**
 * Whether this process may post to Discord or give out roles. The channel and
 * role IDs live in the database, so anyone pointed at a database with them
 * filled in would otherwise post for real. It takes DISCORD_POSTING=on as well
 * as a production build, so copying production's .env to a dev machine is not
 * enough to start posting from it.
 *
 * bot/utils.ts enforces this for the messages and roles sent through it. Check
 * it yourself where you post any other way, as /omni-make-pick does, or where
 * you would otherwise report or record something as posted.
 */
export const isDiscordPostingOn = () =>
  process.env.NODE_ENV === 'production' && process.env.DISCORD_POSTING === 'on';
