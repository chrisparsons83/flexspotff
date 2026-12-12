import { prisma } from '~/db.server';
import {
  chooseD12LineupSource,
  lineupFromLeagueInfo,
  lineupFromStored,
  parseStoredRosterOwners,
  rosterOwnersFromStored,
  scoreD12Matchup,
} from '~/libs/d12/plan';
import type {
  D12LeagueLineup,
  D12SyncTrigger,
  StoredD12Lineup,
} from '~/libs/d12/plan';
import {
  getDraftPicks,
  getLeagueDrafts,
  getLeagueInfo,
  getLeagueMatchups,
  getLeagueRosterOwners,
} from '~/libs/sleeper/api.server';
import {
  getOwnerToUserIdMap,
  resolveLeagueOwners,
} from '~/libs/sleeper/owners.server';
import { getNflState } from '~/libs/syncs.server';
import { upsertD12DraftPicksForLeague } from '~/models/d12draftpick.server';
import type { D12League } from '~/models/d12league.server';
import {
  getD12LeaguesBySeasonId,
  storeD12LeagueSettings,
} from '~/models/d12league.server';
import { getD12SeasonByYear } from '~/models/d12season.server';
import { getPlayersBySleepersIds } from '~/models/players.server';

/** D12 mirrors the NFL regular season, which the leaderboard caps at week 17. */
export const LAST_D12_WEEK = 17;

export type { D12LeagueLineup } from '~/libs/d12/plan';
export { resolveLeagueOwners };
export { parseSleeperLeagueIdFromUrl } from '~/libs/sleeper/league-url';

export async function getSleeperLeagueInfo(sleeperLeagueId: string) {
  return getLeagueInfo(sleeperLeagueId);
}

/**
 * How many of a league's rosters we can already attribute to a member. Shown
 * when an admin adds a league, as a warning that Sleeper accounts still need
 * matching up.
 */
export async function inferD12LeagueUsers(sleeperLeagueId: string) {
  const { rosterToOwner, ownerToUserId } = await resolveLeagueOwners(
    sleeperLeagueId,
  );

  return Array.from(rosterToOwner.values())
    .map(sleeperOwnerID => ({
      sleeperOwnerID,
      userId: ownerToUserId.get(sleeperOwnerID),
    }))
    .filter((entry): entry is { sleeperOwnerID: string; userId: string } =>
      Boolean(entry.userId),
    );
}

/**
 * Reads the scoring shape of a D12 league off Sleeper.
 *
 * Callers syncing several weeks of one league should fetch this once and pass it
 * in - it never changes mid-season.
 */
export async function getD12LeagueLineup(
  sleeperLeagueId: string,
): Promise<D12LeagueLineup> {
  return lineupFromLeagueInfo(await getLeagueInfo(sleeperLeagueId));
}

export async function syncD12LeagueWeek(
  league: D12League,
  week: number,
  rosterToOwner: Map<number, string>,
  ownerToUserId: Map<string, string>,
  lineup?: D12LeagueLineup,
): Promise<string[]> {
  const [matchups, resolvedLineup] = await Promise.all([
    getLeagueMatchups(league.sleeperLeagueId, week),
    lineup
      ? Promise.resolve(lineup)
      : getD12LeagueLineup(league.sleeperLeagueId),
  ]);

  // Positions for every player on every roster in the league, in one query. Only
  // best ball needs them, since it picks the lineup rather than reading it. The
  // map is cached on the lineup, so a multi-week sync only looks up IDs it has
  // not seen on an earlier week.
  const { positionBySleeperId } = resolvedLineup;
  if (resolvedLineup.bestBall) {
    const newSleeperIds = Array.from(
      new Set(
        matchups.flatMap(matchup => Object.keys(matchup.players_points ?? {})),
      ),
    ).filter(sleeperId => !positionBySleeperId.has(sleeperId));
    if (newSleeperIds.length > 0) {
      // Seeded null so an ID with no player row counts as looked up, rather than
      // being re-queried on every remaining week of the season.
      for (const sleeperId of newSleeperIds) {
        positionBySleeperId.set(sleeperId, null);
      }
      for (const player of await getPlayersBySleepersIds(newSleeperIds)) {
        positionBySleeperId.set(player.sleeperId, player.position);
      }
    }
  }

  const upserts = [];
  const unplaceable = new Set<string>();
  const unknownSlots = new Set<string>();
  let rostersMissingPlayerPoints = 0;
  for (const matchup of matchups) {
    const ownerId = rosterToOwner.get(matchup.roster_id);
    if (!ownerId) continue;
    const userId = ownerToUserId.get(ownerId);
    if (!userId) continue;

    const {
      points,
      starters,
      startingPlayerPoints,
      unplaceable: matchupUnplaceable,
      unknownSlots: matchupUnknownSlots,
      missingPlayersPoints,
    } = scoreD12Matchup(matchup, resolvedLineup);
    for (const sleeperId of matchupUnplaceable) unplaceable.add(sleeperId);
    for (const slot of matchupUnknownSlots) unknownSlots.add(slot);
    if (missingPlayersPoints) rostersMissingPlayerPoints++;

    upserts.push(
      prisma.d12WeekScore.upsert({
        where: {
          d12LeagueId_userId_week: {
            d12LeagueId: league.id,
            userId,
            week,
          },
        },
        update: { points, starters, startingPlayerPoints },
        create: {
          d12LeagueId: league.id,
          userId,
          week,
          points,
          starters,
          startingPlayerPoints,
        },
      }),
    );
  }

  await prisma.$transaction(upserts);

  // Everything below is points the best-ball lineup could not account for.
  // Reported through the same channel as a failed league rather than silently
  // storing an undercount.
  const errors: string[] = [];
  const where = `"${league.name}" week ${week}`;

  if (resolvedLineup.bestBallUnscorable) {
    errors.push(
      `${where}: Sleeper reports this league as best ball but returned no roster_positions, so the week was stored as Sleeper's frozen-starters total, which understates a best-ball score.`,
    );
  }
  if (rostersMissingPlayerPoints > 0) {
    errors.push(
      `${where}: Sleeper returned no players_points for ${rostersMissingPlayerPoints} roster(s), so their frozen-starters total was stored instead of the best-ball optimum.`,
    );
  }
  if (unknownSlots.size > 0) {
    errors.push(
      `${where}: unrecognised roster slot(s) ${Array.from(unknownSlots).join(
        ', ',
      )} were left empty, so whatever would have filled them is missing from the best-ball total.`,
    );
  }
  if (unplaceable.size > 0) {
    errors.push(
      `${where}: no position on record for Sleeper player(s) ${Array.from(
        unplaceable,
      ).join(
        ', ',
      )}, so their points were left out of the best-ball lineup. Run the NFL player sync.`,
    );
  }

  return errors;
}

async function fetchDraftPicks(sleeperLeagueId: string) {
  const drafts = await getLeagueDrafts(sleeperLeagueId);
  const completeDrafts = drafts.filter(d => d.status === 'complete');
  if (completeDrafts.length === 0) return [];
  return getDraftPicks(completeDrafts[0].draft_id);
}

export async function getSleeperDraftPicksForLeague(
  sleeperLeagueId: string,
): Promise<Array<{ player_id: string; pick_no: number; roster_id: number }>> {
  return fetchDraftPicks(sleeperLeagueId);
}

export async function getSleeperDraftPicksByUser(
  sleeperLeagueId: string,
  sleeperOwnerID: string,
): Promise<Array<{ player_id: string; pick_no: number }>> {
  const { rosterToOwner } = await resolveLeagueOwners(sleeperLeagueId);
  const userEntry = Array.from(rosterToOwner.entries()).find(
    ([, ownerId]) => ownerId === sleeperOwnerID,
  );
  if (!userEntry) return [];
  const [userRosterId] = userEntry;
  const allPicks = await fetchDraftPicks(sleeperLeagueId);
  return allPicks.filter(p => p.roster_id === userRosterId);
}

async function getD12LeaguesForYear(year: number) {
  const season = await getD12SeasonByYear(year);
  if (!season) throw new Error(`No D12 season found for year ${year}`);
  return getD12LeaguesBySeasonId(season.id);
}

/** What one run needs to score a league's week. */
type D12LeagueSyncData = {
  lineup: D12LeagueLineup;
  rosterToOwner: Map<number, string>;
  ownerToUserId: Map<string, string>;
};

/** The settings and owners as the last refresh stored them. */
function storedD12Lineup(league: D12League): StoredD12Lineup {
  return {
    rosterPositions: league.rosterPositions,
    bestBall: league.bestBall,
    rosterOwners: parseStoredRosterOwners(league.rosterOwners),
    refreshedAt: league.settingsRefreshedAt,
  };
}

/**
 * Reads a league's lineup settings and roster owners from Sleeper and stores
 * them, so later live runs can skip both calls.
 */
async function refreshD12LeagueSettings(league: D12League) {
  const [rosters, lineup] = await Promise.all([
    getLeagueRosterOwners(league.sleeperLeagueId),
    getD12LeagueLineup(league.sleeperLeagueId),
  ]);

  const rosterToOwner = new Map<number, string>();
  for (const roster of rosters) {
    if (roster.owner_id) rosterToOwner.set(roster.roster_id, roster.owner_id);
  }

  await storeD12LeagueSettings(league.id, {
    rosterPositions: lineup.rosterPositions,
    // Sleeper's own setting, not the effective one: an unscorable best-ball
    // league has to keep being reported as such on later runs.
    bestBall: lineup.declaredBestBall,
    rosterOwners: Object.fromEntries(rosterToOwner),
    settingsRefreshedAt: new Date(),
  });

  return { lineup, rosterToOwner };
}

/**
 * What a run uses to score a week, from storage while that is fresh enough and
 * straight from Sleeper otherwise.
 */
async function resolveD12LeagueSyncData(
  league: D12League,
  trigger: D12SyncTrigger,
  ownerToUserId: Map<string, string>,
  now: Date,
): Promise<D12LeagueSyncData> {
  const stored = storedD12Lineup(league);
  if (chooseD12LineupSource({ stored, trigger, now }) === 'stored') {
    return {
      lineup: lineupFromStored(stored),
      rosterToOwner: rosterOwnersFromStored(stored.rosterOwners),
      ownerToUserId,
    };
  }

  return {
    ...(await refreshD12LeagueSettings(league)),
    ownerToUserId,
  };
}

/**
 * Syncs one week across every D12 league.
 *
 * This is what the five-minute score monitor calls. Syncing the whole season on
 * that cadence would be roughly a hundred Sleeper requests every five minutes,
 * for weeks whose scores were final months ago.
 *
 * A live run reads each league's settings and owners from storage while they
 * are under a day old, so it only asks Sleeper for that week's matchups. The
 * weekly backfill and an admin sync always re-read and store them.
 *
 * @returns one message per league that failed; an empty array means every
 * league synced.
 */
export async function syncD12Week(
  year: number,
  week: number,
  trigger: D12SyncTrigger = 'live',
): Promise<string[]> {
  // The leaderboard stops at week 17 and syncD12Season only ever backfills that
  // far, so a week-18 row written here would be summed into season totals by a
  // read query with no week filter and then never refreshed.
  if (week > LAST_D12_WEEK) return [];

  const leagues = await getD12LeaguesForYear(year);
  // Built once for every league below - it reads the whole member table.
  const owners = await getOwnerToUserIdMap();
  const now = new Date();
  const errors: string[] = [];

  await Promise.all(
    leagues.map(async league => {
      try {
        const data = await resolveD12LeagueSyncData(
          league,
          trigger,
          owners,
          now,
        );
        errors.push(
          ...(await syncD12LeagueWeek(
            league,
            week,
            data.rosterToOwner,
            data.ownerToUserId,
            data.lineup,
          )),
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`"${league.name}" week ${week}: ${msg}`);
      }
    }),
  );

  return errors;
}

/**
 * Full-season backfill, for weeks the live monitor missed and for Sleeper's
 * after-the-fact stat corrections. Always re-reads and stores each league's
 * settings and owners.
 */
export async function syncD12Season(
  year: number,
  trigger: D12SyncTrigger = 'backfill',
): Promise<string[]> {
  const leagues = await getD12LeaguesForYear(year);
  const currentWeek = Math.min((await getNflState()).week, LAST_D12_WEEK);
  const owners = await getOwnerToUserIdMap();
  const now = new Date();
  const errors: string[] = [];

  await Promise.all(
    leagues.map(async league => {
      try {
        // Both are per-league rather than per-week, so they stay out of the loop.
        const data = await resolveD12LeagueSyncData(
          league,
          trigger,
          owners,
          now,
        );
        for (let week = 1; week <= currentWeek; week++) {
          errors.push(
            ...(await syncD12LeagueWeek(
              league,
              week,
              data.rosterToOwner,
              data.ownerToUserId,
              data.lineup,
            )),
          );
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`"${league.name}": ${msg}`);
      }
    }),
  );

  return errors;
}

/**
 * Full-season backfill of one league, for its admin Sync button. Always
 * re-reads and stores the league's settings and owners.
 */
export async function syncD12LeagueSeason(
  league: D12League,
  throughWeek: number,
): Promise<string[]> {
  const owners = await getOwnerToUserIdMap();
  // Both are per-league rather than per-week, so they stay out of the loop.
  const { rosterToOwner, ownerToUserId, lineup } =
    await resolveD12LeagueSyncData(league, 'admin', owners, new Date());

  const errors: string[] = [];
  for (let week = 1; week <= throughWeek; week++) {
    try {
      errors.push(
        ...(await syncD12LeagueWeek(
          league,
          week,
          rosterToOwner,
          ownerToUserId,
          lineup,
        )),
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`Week ${week}: ${msg}`);
    }
  }

  return errors;
}

export async function syncD12DraftPicksForSeason(
  year: number,
): Promise<string[]> {
  const leagues = await getD12LeaguesForYear(year);
  const owners = await getOwnerToUserIdMap();
  const errors: string[] = [];

  await Promise.all(
    leagues.map(async league => {
      try {
        const [picks, { rosterToOwner, ownerToUserId }] = await Promise.all([
          getSleeperDraftPicksForLeague(league.sleeperLeagueId),
          resolveLeagueOwners(league.sleeperLeagueId, owners),
        ]);
        if (picks.length === 0) return;
        const enriched = picks.map(pick => {
          const ownerId = rosterToOwner.get(pick.roster_id);
          const userId = ownerId ? ownerToUserId.get(ownerId) ?? null : null;
          return { sleeperId: pick.player_id, pickNo: pick.pick_no, userId };
        });
        await upsertD12DraftPicksForLeague(league.id, enriched);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`"${league.name}": ${msg}`);
      }
    }),
  );

  return errors;
}
