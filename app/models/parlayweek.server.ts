import type { ParlayWeek } from '@prisma/client';
import { prisma } from '~/db.server';
import {
  type LineScope,
  type ParlayLineInput,
  diffLines,
} from '~/libs/parlay/lines';

export type { ParlayWeek } from '@prisma/client';

type ParlayWeekCreateInput = Omit<
  ParlayWeek,
  'id' | 'createdAt' | 'updatedAt' | 'linesFetchedAt'
>;

export async function createParlayWeek(parlayWeek: ParlayWeekCreateInput) {
  return prisma.parlayWeek.create({
    data: parlayWeek,
  });
}

export async function getParlayWeek(id: ParlayWeek['id']) {
  return prisma.parlayWeek.findUnique({
    where: {
      id,
    },
  });
}

export async function getParlayWeekByYearAndWeek(
  year: ParlayWeek['year'],
  weekNumber: ParlayWeek['weekNumber'],
) {
  return prisma.parlayWeek.findUnique({
    where: {
      parlayYearAndWeek: { year, weekNumber },
    },
  });
}

export async function getParlayWeeksByYear(year: ParlayWeek['year']) {
  return prisma.parlayWeek.findMany({
    where: {
      year,
    },
    orderBy: {
      weekNumber: 'desc',
    },
  });
}

export async function getNewestParlayWeekForYear(year: ParlayWeek['year']) {
  return prisma.parlayWeek.findFirst({
    where: {
      year,
    },
    orderBy: {
      weekNumber: 'desc',
    },
  });
}

export async function updateParlayWeek(parlayWeek: ParlayWeek) {
  return prisma.parlayWeek.update({
    where: {
      id: parlayWeek.id,
    },
    data: parlayWeek,
  });
}

async function createParlayWeekWithLines(
  year: ParlayWeek['year'],
  weekNumber: ParlayWeek['weekNumber'],
  lines: ParlayLineInput[],
  isOpen: boolean,
) {
  // A nested create writes the board in the same statement, so the week can
  // never exist without the lines it was created for.
  return prisma.parlayWeek.create({
    data: {
      year,
      weekNumber,
      isOpen,
      isWeekScored: false,
      autoManaged: true,
      openAlertedAt: null,
      scoreAlertedAt: null,
      openAttempts: 0,
      bracketAlertedAt: null,
      linesFetchedAt: lines.length > 0 ? new Date() : null,
      lines: { create: lines },
    },
  });
}

/**
 * Creates a closed, automation-owned week holding the lines known so far. The
 * automation uses this while it waits for the rest of the slate, so an admin
 * can see the partial board and finish it by hand.
 */
export async function createClosedParlayWeekWithLines(
  year: ParlayWeek['year'],
  weekNumber: ParlayWeek['weekNumber'],
  lines: ParlayLineInput[],
) {
  return createParlayWeekWithLines(year, weekNumber, lines, false);
}

/**
 * Creates an automation-owned week, writes the whole board and opens it in one
 * statement, so a crash cannot leave an open week without its lines.
 */
export async function createAndOpenParlayWeek(
  year: ParlayWeek['year'],
  weekNumber: ParlayWeek['weekNumber'],
  lines: ParlayLineInput[],
) {
  return createParlayWeekWithLines(year, weekNumber, lines, true);
}

/**
 * Brings a week's board up to date with a fetch, in one transaction. A moved
 * line is withdrawn and its new price added as a new line, so saved parlays
 * keep the odds they were saved at. Lines outside the fetch's scope are left
 * alone. `open` opens the week in the same transaction and clears any
 * first-failure marker so a later failure can alert again.
 */
export async function writeParlayWeekLines(
  parlayWeek: ParlayWeek,
  lines: ParlayLineInput[],
  scope: LineScope,
  { open = false }: { open?: boolean } = {},
) {
  const existing = await prisma.parlayLine.findMany({
    where: { parlayWeekId: parlayWeek.id, isWithdrawn: false },
  });
  const { withdraw, create } = diffLines(existing, lines, scope);

  const results = await prisma.$transaction([
    prisma.parlayLine.updateMany({
      where: { id: { in: withdraw } },
      data: { isWithdrawn: true },
    }),
    prisma.parlayLine.createMany({
      data: create.map(line => ({ ...line, parlayWeekId: parlayWeek.id })),
    }),
    prisma.parlayWeek.update({
      where: { id: parlayWeek.id },
      data: {
        linesFetchedAt: new Date(),
        ...(open ? { isOpen: true, openAlertedAt: null } : {}),
      },
    }),
  ]);

  return {
    parlayWeek: results[results.length - 1] as ParlayWeek,
    withdrawn: withdraw.length,
    created: create.length,
  };
}

/** Writes the board and opens the week in one transaction. */
export async function openParlayWeekWithLines(
  parlayWeek: ParlayWeek,
  lines: ParlayLineInput[],
  scope: LineScope,
) {
  return writeParlayWeekLines(parlayWeek, lines, scope, { open: true });
}

/** Records that the week's waiting-on-an-admin alert went out. */
export async function markParlayWeekScoreAlerted(
  parlayWeek: ParlayWeek,
  alertedAt = new Date(),
) {
  return prisma.parlayWeek.update({
    where: { id: parlayWeek.id },
    data: { scoreAlertedAt: alertedAt },
  });
}

/**
 * Records that the automation's failed-open alert for a week went out. Later
 * runs see this and stay quiet; opening the week clears it.
 */
export async function markParlayWeekOpenAlerted(
  parlayWeek: ParlayWeek,
  alertedAt = new Date(),
) {
  return prisma.parlayWeek.update({
    where: { id: parlayWeek.id },
    data: { openAlertedAt: alertedAt },
  });
}

/**
 * Counts one automatic attempt to open the week. It is written before the
 * Odds API call, so a run that dies mid-call still uses up its attempt.
 */
export async function recordParlayOpenAttempt(parlayWeek: ParlayWeek) {
  return prisma.parlayWeek.update({
    where: { id: parlayWeek.id },
    data: { openAttempts: { increment: 1 } },
  });
}

/** Records that the incomplete-bracket alert for a playoff round went out. */
export async function markParlayWeekBracketAlerted(
  parlayWeek: ParlayWeek,
  alertedAt = new Date(),
) {
  return prisma.parlayWeek.update({
    where: { id: parlayWeek.id },
    data: { bracketAlertedAt: alertedAt },
  });
}
