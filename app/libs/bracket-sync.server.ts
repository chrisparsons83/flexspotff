import { classifyBracket, sleeperBracketJson } from './bracket';
import { countSleeperCall } from '~/libs/sleeper/client.server';
import type { League } from '~/models/league.server';
import { replacePlayoffGames } from '~/models/playoffgame.server';
import { getSeasonState } from '~/models/seasonState.server';
import { getTeams } from '~/models/team.server';
import { regularSeasonIsOver } from '~/utils/seasonStructure';

/**
 * Pulls both postseason brackets for a league out of Sleeper and stores them.
 *
 * Sleeper serves the winners and losers brackets separately, and they share a
 * shape, so both go through the same classification. Which side advances is
 * detected per bracket rather than assumed - the sacko bracket advances whoever
 * scores least - so the sacko lands on the right member.
 *
 * Nothing is stored until the league's regular season is over. Before that
 * Sleeper serves a projected bracket seeded from the standings of the moment,
 * which is never the league's bracket. Once it is over the bracket is real
 * whether or not a game has been decided, and each sync replaces what was
 * stored outright.
 */

const BRACKETS = [
  { bracket: 'WINNERS', path: 'winners_bracket' },
  { bracket: 'LOSERS', path: 'losers_bracket' },
] as const;

export async function syncLeagueBrackets(league: League): Promise<number> {
  if (!regularSeasonIsOver(league, await getSeasonState())) return 0;

  // Sleeper identifies bracket sides by roster id, which is only unique within
  // a league, so the lookup has to be built per league.
  const teams = await getTeams(league.id);
  const teamIdByRosterId = new Map(teams.map(team => [team.rosterId, team.id]));
  const resolve = (rosterId: number | null) =>
    rosterId === null ? null : teamIdByRosterId.get(rosterId) ?? null;

  let gamesStored = 0;

  for (const { bracket, path } of BRACKETS) {
    // Not `sleeperFetch`: a missing bracket is expected here, not an error.
    countSleeperCall();
    const res = await fetch(
      // eslint-disable-next-line no-restricted-syntax
      `https://api.sleeper.app/v1/league/${league.sleeperLeagueId}/${path}`,
    );

    // A league whose season never reached the playoffs has no bracket, and old
    // leagues may no longer be served at all. Neither is an error.
    if (!res.ok) {
      console.warn(
        `No ${path} for league ${league.name} (${league.year}): HTTP ${res.status}`,
      );
      continue;
    }

    // Before a bracket is generated Sleeper answers 200 with a null body rather
    // than a 404, so this is the ordinary in-season case, not a failure.
    const body = await res.json();
    if (body === null) continue;

    const entries = sleeperBracketJson.parse(body);

    // Nothing to replace the stored games with, so leave them be.
    if (entries.length === 0) continue;

    const { games } = classifyBracket(entries, bracket);

    await replacePlayoffGames(
      league.id,
      bracket,
      games.map(game => ({
        round: game.round,
        matchupId: game.matchupId,
        placement: game.placement,
        topFromMatchupId: game.topFromMatchupId,
        bottomFromMatchupId: game.bottomFromMatchupId,
        isTitleGame: game.isTitleGame,
        countsTowardRecord: game.countsTowardRecord,
        topTeamId: resolve(game.topRosterId),
        bottomTeamId: resolve(game.bottomRosterId),
        winningTeamId: resolve(game.winningRosterId),
        losingTeamId: resolve(game.losingRosterId),
        advancingTeamId: resolve(game.advancingRosterId),
      })),
    );
    gamesStored += games.length;
  }

  return gamesStored;
}

/**
 * Backfills brackets across many leagues.
 *
 * Failures are collected rather than thrown so one league Sleeper no longer
 * serves cannot abort a backfill of every season since 2018.
 */
export async function syncMultipleLeagueBrackets(leagues: League[]): Promise<{
  syncedCount: number;
  gamesStored: number;
  errorCount: number;
  errors: Array<{ leagueName: string; error: string }>;
}> {
  let syncedCount = 0;
  let gamesStored = 0;
  let errorCount = 0;
  const errors: Array<{ leagueName: string; error: string }> = [];

  for (const league of leagues) {
    try {
      gamesStored += await syncLeagueBrackets(league);
      syncedCount++;
    } catch (error) {
      errorCount++;
      errors.push({
        leagueName: `${league.name} ${league.year}`,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      console.error(
        `Failed to sync brackets for ${league.name} ${league.year}:`,
        error,
      );
    }
  }

  return { syncedCount, gamesStored, errorCount, errors };
}
