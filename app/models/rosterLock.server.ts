import type { League, RosterLock } from '@prisma/client';
import { prisma } from '~/db.server';

export type { RosterLock } from '@prisma/client';

export async function getRosterLocks(leagueId: League['id']) {
  return prisma.rosterLock.findMany({ where: { leagueId } });
}

/** Safe to repeat: two runs at once both end with the one row. */
export async function recordRosterLock({
  leagueId,
  rosterId,
  bracket,
  round,
}: Pick<RosterLock, 'leagueId' | 'rosterId' | 'bracket' | 'round'>) {
  return prisma.rosterLock.upsert({
    where: { leagueId_rosterId: { leagueId, rosterId } },
    create: { leagueId, rosterId, bracket, round },
    update: {},
  });
}

export async function markBackInContentionAlerted(ids: RosterLock['id'][]) {
  return prisma.rosterLock.updateMany({
    where: { id: { in: ids } },
    data: { backInContentionAlertedAt: new Date() },
  });
}

/** What a roster lock alert was about, so it is posted once a playoff week. */
export type RosterLockAlertKey = { year: number; week: number; key: string };

/** The ones of `keys` admins have not been alerted about. */
export async function withoutAlertedRosterLocks<T extends RosterLockAlertKey>(
  keys: T[],
): Promise<T[]> {
  if (keys.length === 0) return [];

  const alerted = await prisma.rosterLockAlert.findMany({
    where: { OR: keys.map(({ year, week, key }) => ({ year, week, key })) },
  });
  return keys.filter(
    ({ year, week, key }) =>
      !alerted.some(
        row => row.year === year && row.week === week && row.key === key,
      ),
  );
}

export async function recordRosterLockAlerts(keys: RosterLockAlertKey[]) {
  return prisma.rosterLockAlert.createMany({
    data: keys.map(({ year, week, key }) => ({ year, week, key })),
    skipDuplicates: true,
  });
}
