import type { BracketType } from '@prisma/client';
import { prisma } from '~/db.server';

export type { PlayoffGame } from '@prisma/client';

export type PlayoffGameInput = {
  round: number;
  matchupId: number;
  placement: number | null;
  /** The `matchupId`s feeding each side by their moving-on team, if any. */
  topFromMatchupId: number | null;
  bottomFromMatchupId: number | null;
  isTitleGame: boolean;
  countsTowardRecord: boolean;
  topTeamId: string | null;
  bottomTeamId: string | null;
  winningTeamId: string | null;
  losingTeamId: string | null;
  advancingTeamId: string | null;
};

/**
 * Swaps one bracket of a league for a fresh copy, all or nothing.
 *
 * Replaced rather than upserted by `matchupId`: a bracket that is regenerated
 * can drop or renumber games, and an upsert would leave the old ones behind as
 * orphans next to the real ones. Delete and insert share a transaction so a
 * reader never sees the bracket half-written, or empty.
 */
export async function replacePlayoffGames(
  leagueId: string,
  bracket: BracketType,
  games: PlayoffGameInput[],
) {
  await prisma.$transaction([
    prisma.playoffGame.deleteMany({ where: { leagueId, bracket } }),
    prisma.playoffGame.createMany({
      data: games.map(game => ({ ...game, leagueId, bracket })),
    }),
  ]);
}

const PLAYOFF_TEAM = { include: { user: true } } as const;

/**
 * A league's playoff games in both brackets, round by round, with the teams
 * and their managers.
 */
export async function getPlayoffGamesByLeague(leagueId: string) {
  return prisma.playoffGame.findMany({
    where: { leagueId },
    orderBy: [{ bracket: 'asc' }, { round: 'asc' }, { matchupId: 'asc' }],
    include: {
      topTeam: PLAYOFF_TEAM,
      bottomTeam: PLAYOFF_TEAM,
      winningTeam: PLAYOFF_TEAM,
    },
  });
}

export async function countPlayoffGamesByLeague(leagueId: string) {
  return prisma.playoffGame.count({ where: { leagueId } });
}
