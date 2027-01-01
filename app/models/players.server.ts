import type { Player } from '@prisma/client';
import { prisma } from '~/db.server';

export type { Player } from '@prisma/client';

export type PlayerCreate = Omit<Player, 'id'>;

export async function getPlayer(id: Player['id']) {
  return prisma.player.findUnique({
    where: {
      id,
    },
  });
}

export async function getPlayers() {
  return prisma.player.findMany({});
}

export async function getActivePlayersByPosition(position: Player['position']) {
  return prisma.player.findMany({
    where: {
      position,
      NOT: [
        {
          nflTeam: null,
        },
      ],
    },
    orderBy: [
      {
        lastName: 'asc',
      },
      { firstName: 'asc' },
    ],
  });
}

export async function getPlayersByIDs(ids: Player['id'][]) {
  return prisma.player.findMany({
    where: {
      id: {
        in: ids,
      },
    },
  });
}

export async function getPlayersBySleepersIds(
  sleeperIds: Player['sleeperId'][],
) {
  return prisma.player.findMany({
    where: { sleeperId: { in: sleeperIds } },
  });
}

export async function upsertPlayer(player: PlayerCreate) {
  return prisma.player.upsert({
    where: {
      sleeperId: player.sleeperId,
    },
    update: {
      ...player,
    },
    create: {
      ...player,
    },
  });
}

/** The players on any of these NFL teams, for matching names to rows. */
export async function getPlayersOnNflTeams(teamIds: string[]) {
  return prisma.player.findMany({
    where: { currentNFLTeamId: { in: teamIds } },
    select: { id: true, fullName: true, currentNFLTeamId: true },
  });
}

export async function getPlayersWithTeamsByIds(ids: Player['id'][]) {
  return prisma.player.findMany({
    where: { id: { in: ids } },
    include: { currentNFLTeam: true },
  });
}

/** Every player at these positions who is on an NFL team, with that team. */
export async function getRosteredPlayersByPositions(positions: string[]) {
  return prisma.player.findMany({
    where: {
      position: { in: positions },
      currentNFLTeamId: { not: null },
    },
    include: { currentNFLTeam: true },
  });
}
