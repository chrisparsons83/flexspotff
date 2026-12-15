import { syncAdp } from './syncs.server';
import { DateTime } from 'luxon';
import { ZodError } from 'zod';
import {
  getDraft,
  getLeagueInfo,
  getLeagueRosters,
  getLeagueUsers,
} from '~/libs/sleeper/api.server';
import { getOwnerToUserIdMap } from '~/libs/sleeper/owners.server';
import { updateLeague, type League } from '~/models/league.server';
import { getSetting } from '~/models/siteSetting.server';
import { createTeam, getTeams, updateTeam } from '~/models/team.server';
import { reclassifyRegularSeasonGames } from '~/models/teamgame.server';
import { SLEEPER_ADMIN_ID } from '~/utils/constants';
import {
  isUsablePlayoffWeekStart,
  leaguePlayedMedianGames,
  regularSeasonWeeks,
  teamsHaveMedianResults,
} from '~/utils/seasonStructure';

/**
 * Syncs a single league with Sleeper API data
 * @param league - The league to sync
 * @param ownerToUserId - a map from getOwnerToUserIdMap(). Callers syncing
 * several leagues should build it once and pass it in, since it reads every
 * member row.
 * @returns Promise that resolves when sync is complete
 */
export async function syncLeague(
  league: League,
  ownerToUserId?: Map<string, string>,
): Promise<void> {
  // Fetch data from Sleeper API
  const [rosters, sleeperDraft] = await Promise.all([
    getLeagueRosters(league.sleeperLeagueId),
    getDraft(league.sleeperDraftId),
  ]);

  const adminSleeperId =
    (await getSetting('sleeperAdminId')) ?? SLEEPER_ADMIN_ID;

  const sleeperTeams = rosters.map(team => ({
    ...team,
    owner_id: team.owner_id
      ? team.owner_id
      : team.league_id === '335507311525122048'
      ? // Ice did something stupid with his team in Champs this year so this fixes that
        '76491376673832960'
      : adminSleeperId,
  }));

  // Get existing teams for this league
  const existingTeamsSleeperOwners = (await getTeams(league.id)).map(team => [
    team.sleeperOwnerId,
    team.id,
  ]);

  // Get users once for this sync operation.
  const resolvedOwnerToUserId = ownerToUserId ?? (await getOwnerToUserIdMap());

  // Update league draft date if available. start_time is epoch milliseconds.
  if (sleeperDraft.start_time) {
    await updateLeague({
      id: league.id,
      draftDateTime: DateTime.fromSeconds(
        sleeperDraft.start_time / 1000,
      ).toJSDate(),
    });
  }

  // Clean up legacy league names (2018 cleanup)
  if (league.name.match(/^FFDC - /)) {
    await updateLeague({
      id: league.id,
      name: league.name.replace(/^FFDC - /, ''),
    });
  }

  // Sync teams
  const teamPromises = [];
  for (const sleeperTeam of sleeperTeams) {
    // Skip admin teams
    if (!sleeperTeam.owner_id || sleeperTeam.owner_id === adminSleeperId) {
      continue;
    }

    // Parse median record from metadata.record string
    // Each week has 2 characters: first is H2H result, second is median result
    const recordString = sleeperTeam.metadata?.record || '';
    let medianWins = 0;
    let medianTies = 0;
    let medianLosses = 0;

    for (let i = 1; i < recordString.length; i += 2) {
      const medianResult = recordString[i];
      if (medianResult === 'W') medianWins++;
      else if (medianResult === 'T') medianTies++;
      else if (medianResult === 'L') medianLosses++;
    }

    const team = {
      wins: sleeperTeam.settings.wins,
      losses: sleeperTeam.settings.losses,
      ties: sleeperTeam.settings.ties,
      medianWins,
      medianTies,
      medianLosses,
      sleeperOwnerId: sleeperTeam.owner_id!,
      pointsFor:
        (sleeperTeam.settings.fpts ?? 0) +
        0.01 * (sleeperTeam.settings.fpts_decimal ?? 0),
      pointsAgainst:
        (sleeperTeam.settings.fpts_against ?? 0) +
        0.01 * (sleeperTeam.settings.fpts_against_decimal ?? 0),
      rosterId: sleeperTeam.roster_id,
      leagueId: league.id,
      draftPosition: sleeperDraft.draft_order
        ? sleeperDraft.draft_order[sleeperTeam.owner_id]
        : null,
      userId: resolvedOwnerToUserId.get(sleeperTeam.owner_id!) ?? null,
    };

    // Update existing team or create new one
    const existingTeam = existingTeamsSleeperOwners.filter(
      team => team[0] === sleeperTeam.owner_id,
    );

    if (existingTeam.length > 0) {
      teamPromises.push(updateTeam({ id: existingTeam[0][1], ...team }));
    } else {
      teamPromises.push(createTeam(team));
    }
  }

  await Promise.all(teamPromises);

  await syncLeagueSeasonStructure(league);

  // Sync ADP if league hasn't drafted yet
  if (!league.isDrafted) {
    await syncAdp(league);
  }
}

/**
 * Records how this league was actually configured: when its playoffs started,
 * and whether it played median games.
 *
 * Both used to be inferred from hardcoded year rules. `playoffWeekStart` comes
 * from Sleeper because only Sleeper knows it; `hasMedianScoring` is derived from
 * the team rows we just wrote, because the median results are already in them
 * and asking Sleeper would only duplicate a fact we hold.
 *
 * A failure here is logged rather than thrown. This runs after the teams are
 * saved, and losing a whole league's roster sync over a settings lookup would be
 * a bad trade - the fields stay null and the historical fallback keeps applying.
 */
export async function syncLeagueSeasonStructure(league: League): Promise<void> {
  const teams = await getTeams(league.id);

  // Three signals, because no one of them covers every season. The stored value
  // wins first so a league known to play medians never flickers back mid-season.
  // Sleeper's median string covers a season in progress but only exists for
  // recent years; the games count is retroactive and exact but only settles once
  // the regular season is over. Together they cover every league we have.
  const hasMedianScoring =
    league.hasMedianScoring ||
    teamsHaveMedianResults(teams) ||
    leaguePlayedMedianGames({
      teams,
      regularSeasonWeeks: regularSeasonWeeks({
        year: league.year,
        playoffWeekStart: league.playoffWeekStart,
      }),
    });

  let playoffWeekStart: number | null = league.playoffWeekStart;
  try {
    const sleeperLeague = await getLeagueInfo(league.sleeperLeagueId);
    const reported = sleeperLeague.settings?.playoff_week_start;
    if (isUsablePlayoffWeekStart(reported)) {
      playoffWeekStart = reported;
    } else if (reported !== undefined && reported !== null) {
      console.warn(
        `Ignoring implausible playoff_week_start ${reported} for league ${league.name} ${league.year}`,
      );
    }
  } catch (error) {
    console.warn(
      `Could not read Sleeper settings for league ${league.name}:`,
      error,
    );
  }

  await updateLeague({ id: league.id, playoffWeekStart, hasMedianScoring });
  // Games already stored were filed against the boundary as it stood then.
  await reclassifyRegularSeasonGames({ ...league, playoffWeekStart });
}

/**
 * Syncs multiple leagues with error handling
 * @param leagues - Array of leagues to sync
 * @returns Object with sync results
 */
export async function syncMultipleLeagues(leagues: League[]): Promise<{
  syncedCount: number;
  errorCount: number;
  errors: Array<{ leagueName: string; error: string }>;
}> {
  let syncedCount = 0;
  let errorCount = 0;
  const errors: Array<{ leagueName: string; error: string }> = [];

  // Built once for the whole run rather than per league.
  const ownerToUserId = await getOwnerToUserIdMap();

  for (const league of leagues) {
    try {
      await syncLeague(league, ownerToUserId);
      syncedCount++;
      console.log(`✅ Successfully synced league: ${league.name}`);
    } catch (error) {
      errorCount++;
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      errors.push({ leagueName: league.name, error: errorMessage });
      console.error(`❌ Failed to sync league ${league.name}:`, error);
    }
  }

  return { syncedCount, errorCount, errors };
}

export type SleeperLeagueUser = {
  sleeperOwnerId: string;
  username: string | null;
  displayName: string | null;
  teamName: string | null;
};

/**
 * Looks up the display names behind the Sleeper owner IDs in a league. Teams
 * only ever store the owner ID, so this is the only way to put a human-readable
 * name next to an unmatched team.
 * @param sleeperLeagueId - The Sleeper league ID to look up
 * @returns The league's Sleeper users keyed by owner ID
 */
export async function getSleeperLeagueUsers(
  sleeperLeagueId: League['sleeperLeagueId'],
): Promise<Map<string, SleeperLeagueUser>> {
  // Sleeper answers 200 with a null body for a league ID it doesn't know, so a
  // bad ID gets past the status check and fails to parse. A raw ZodError
  // message is a JSON blob, and this one goes in front of an admin.
  let sleeperUsers;
  try {
    sleeperUsers = await getLeagueUsers(sleeperLeagueId);
  } catch (error) {
    // Only a parse failure means "that isn't a league we know". A bad status or
    // a dead connection has to keep its own message, or a Sleeper outage tells
    // the admin their league ID is wrong.
    if (error instanceof ZodError) {
      throw new Error(
        `Sleeper returned no usable user list for league ${sleeperLeagueId}`,
      );
    }
    throw error;
  }

  return new Map(
    sleeperUsers.map(sleeperUser => [
      sleeperUser.user_id,
      {
        sleeperOwnerId: sleeperUser.user_id,
        username: sleeperUser.username ?? null,
        displayName: sleeperUser.display_name ?? null,
        teamName: sleeperUser.metadata?.team_name ?? null,
      },
    ]),
  );
}
