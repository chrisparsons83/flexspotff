import type { Prisma, Writeup } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '~/db.server';
import type { NamedMembers } from '~/libs/writeups/text';

export type { Writeup } from '@prisma/client';

/** What says which writeup it is: there is one per game per week. */
export type WriteupKey = Pick<Writeup, 'game' | 'year' | 'week'>;

const byKey = ({ game, year, week }: WriteupKey) => ({
  game_year_week: { game, year, week },
});

const withPoster = {
  postedBy: { select: { discordName: true } },
} as const;

export async function getWriteup(key: WriteupKey) {
  return prisma.writeup.findUnique({
    where: byKey(key),
    include: withPoster,
  });
}

export async function getWriteupsByYear(year: number) {
  return prisma.writeup.findMany({ where: { year }, include: withPoster });
}

export async function updateWriteup(
  id: Writeup['id'],
  data: Prisma.WriteupUncheckedUpdateInput,
) {
  return prisma.writeup.update({ where: { id }, data });
}

/**
 * Records that Discord no longer has a writeup's messages. Does nothing, and
 * says so, if the writeup has been changed since it was read or is being sent
 * now, since the messages looked up may not be the ones it has.
 */
export async function markMessagesGone({
  id,
  messageIds,
}: Pick<Writeup, 'id' | 'messageIds'>) {
  const { count } = await prisma.writeup.updateMany({
    where: { id, messageIds: { equals: messageIds }, sendingUntil: null },
    data: { messagesGone: true },
  });
  return count > 0;
}

/** Longer than any one post takes, so only a crash leaves it to run out. */
const SENDING_MS = 2 * 60 * 1000;

/**
 * Takes a writeup for one admin to change, creating it if nobody has started
 * it, and returns it as it stands. Null when someone else is changing it, so
 * two admins pressing Post together can't send it twice. Hand it back with
 * releaseWriteup.
 */
export async function claimWriteup(
  key: WriteupKey,
  now = new Date(),
): Promise<Writeup | null> {
  // skipDuplicates rather than an upsert, which can fail when two admins start
  // the same writeup at once.
  await prisma.writeup.createMany({
    data: [{ ...key, messageIds: [], pingedDiscordIds: [] }],
    skipDuplicates: true,
  });
  // One statement, where updateMany reads the rows before it writes them and
  // so lets two claims through together.
  const count = await prisma.$executeRaw`
    UPDATE "Writeup" SET "sendingUntil" = ${new Date(
      now.getTime() + SENDING_MS,
    )}
    WHERE "game" = ${key.game}::"WriteupGame" AND "year" = ${key.year}
      AND "week" = ${key.week}
      AND ("sendingUntil" IS NULL OR "sendingUntil" < ${now})`;
  if (count === 0) return null;
  return prisma.writeup.findUnique({ where: byKey(key) });
}

export async function releaseWriteup(id: Writeup['id']) {
  await prisma.writeup.update({ where: { id }, data: { sendingUntil: null } });
}

const namedMembers = z.array(
  z.object({ discordId: z.string().nullable(), name: z.string() }),
);
const namedSchema = z.object({
  winner: namedMembers.optional(),
  leader: namedMembers.optional(),
});

/**
 * Whom the placeholders named in the messages Discord has now. Nobody is
 * settled while there are none, so a post that never got through, or was
 * deleted, names whoever is ahead when it is next posted.
 */
export const writeupNamedMembers = (
  writeup: Pick<Writeup, 'placeholders' | 'messageIds' | 'messagesGone'> | null,
): NamedMembers =>
  writeup && writeup.messageIds.length > 0 && !writeup.messagesGone
    ? namedSchema.parse(writeup.placeholders ?? {})
    : {};

/**
 * How far a writeup has got. "Partly posted" is a post that failed partway, and
 * "gone" is one whose messages have been deleted in Discord.
 */
export type WriteupStage =
  | 'draft'
  | 'partlyPosted'
  | 'posted'
  | 'gone'
  | 'skipped';

export function writeupStage(
  writeup: Pick<Writeup, 'state' | 'messageIds' | 'messagesGone'> | null,
): WriteupStage {
  if (!writeup) return 'draft';
  if (writeup.state === 'SKIPPED') return 'skipped';
  if (writeup.messagesGone) return 'gone';
  if (writeup.state === 'POSTED') return 'posted';
  return writeup.messageIds.length > 0 ? 'partlyPosted' : 'draft';
}

export type WriteupStatus = 'notStarted' | 'draft' | 'posted' | 'skipped';

/**
 * A writeup's state as the Writeups page lists it. One deleted in Discord is
 * back to a draft, since nobody can read it until it is posted again.
 */
export function writeupStatus(
  writeup:
    | Pick<Writeup, 'state' | 'text' | 'messageIds' | 'messagesGone'>
    | null
    | undefined,
): WriteupStatus {
  if (!writeup) return 'notStarted';
  const stage = writeupStage(writeup);
  if (stage === 'posted' || stage === 'skipped') return stage;
  // One that was skipped and unskipped has a row with nothing in it.
  return stage === 'draft' && !writeup.text.trim() ? 'notStarted' : 'draft';
}
