import {
  GUILLOTINE_FINAL_WEEK,
  resolveChops,
  resolveRosterOwners,
  weekStarters,
  weeksToSync,
} from './chops';
import type { ChopWeekRow } from './chops';
import { scoreProjection } from './projection';
import type { GuillotineFormat } from '@prisma/client';
import type {
  SleeperAdpJson,
  SleeperDraftListJson,
  SleeperGuillotineRostersJson,
  SleeperLeagueInfoJson,
  SleeperMatchupJson,
  SleeperProjectionsJson,
  SleeperTransaction,
} from '~/libs/sleeper/schemas';

type SleeperAccount = {
  user_id: string;
  username?: string | null;
  display_name?: string | null;
};

/** What a sync fetched from Sleeper for one league. */
export type GuillotineSleeperData = {
  info: SleeperLeagueInfoJson;
  rosters: SleeperGuillotineRostersJson;
  users: SleeperAccount[];
  /** Owners missing from the users list, looked up one by one. */
  departedUsers: SleeperAccount[];
  draft: SleeperDraftListJson[number] | undefined;
  /** Every week in syncWeeks, by week. */
  matchups: Map<number, SleeperMatchupJson>;
  /** Every leg's transactions, in leg order. */
  transactions: SleeperTransaction[];
  picks: SleeperAdpJson;
  /** Null when there is no live week or the fetch failed. */
  projections: SleeperProjectionsJson | null;
  projectionError: string | null;
};

/** What a sync reads from the database for one league. */
export type StoredGuillotineLeague = {
  format: GuillotineFormat;
  /** Sleeper owner ID -> member. */
  ownerToUserId: Map<string, string>;
  /**
   * What the last sync stored. A Live-Week Sync fills the weeks and owners it
   * did not fetch from here, and any sync keeps the Live Week's projections
   * from here when they could not be fetched.
   */
  teams: {
    rosterId: number;
    sleeperOwnerId: string | null;
    sleeperDisplayName: string | null;
    weekScores: StoredGuillotineWeek[];
  }[];
};

export type StoredGuillotineWeek = {
  week: number;
  points: number;
  players: string[];
  starters: string[];
  starterProjections: number[];
};

/** The weeks a sync asks Sleeper for, worked out from its league info. */
export function syncWeeks(info: SleeperLeagueInfoJson) {
  const lastScoredWeek = Math.min(
    info.settings?.last_scored_leg ?? 0,
    GUILLOTINE_FINAL_WEEK,
  );
  const throughWeek = weeksToSync({ status: info.status, lastScoredWeek });
  return {
    lastScoredWeek,
    throughWeek,
    weekNumbers: Array.from({ length: throughWeek }, (_, i) => i + 1),
    // The week still being played, if there is one: the only week
    // projections mean anything for.
    liveWeek: throughWeek > lastScoredWeek ? throughWeek : null,
  };
}

/**
 * The weeks a sync fetches matchups for, which are also the transaction legs
 * it fetches. A Live-Week Sync only ever needs the Live Week and the week
 * before it: last week's stat corrections and waiver claims still land there.
 */
export function weeksToFetch(
  info: SleeperLeagueInfoJson,
  mode: GuillotineSyncMode,
) {
  const { weekNumbers, liveWeek } = syncWeeks(info);
  if (mode === 'full' || liveWeek === null) return weekNumbers;
  return [liveWeek - 1, liveWeek].filter(week => week >= 1);
}

/**
 * A Full Sync re-reads every week and replaces what is stored. A Live-Week
 * Sync re-reads only the Live Week and the week before it, and merges them
 * into what is stored. See GLOSSARY.md.
 */
export type GuillotineSyncMode = 'full' | 'live-week';

/**
 * What started a sync: the score monitor's five-minute run, the hourly job,
 * or an admin pressing Sync or Resync.
 */
export type GuillotineSyncTrigger = 'monitor' | 'hourly' | 'admin';

const FULL_SYNC_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The hourly job's run in this UTC hour is always a Full Sync. */
const DAILY_FULL_SYNC_UTC_HOUR = 10;

/**
 * Decides whether a sync can be a Live-Week Sync. Anything that could leave
 * the stored weeks behind Sleeper's makes it a Full Sync instead.
 */
export function chooseSyncMode({
  info,
  stored,
  trigger,
  now,
}: {
  info: SleeperLeagueInfoJson;
  stored: { lastScoredWeek: number; lastFullSyncAt: Date | null };
  trigger: GuillotineSyncTrigger;
  now: Date;
}): GuillotineSyncMode {
  const { lastScoredWeek, liveWeek } = syncWeeks(info);
  // An admin pressing Sync or Resync wants everything re-read, usually for a
  // stat correction to an older week.
  if (trigger === 'admin') return 'full';
  // Once a day older weeks are re-read too, so their stat corrections land
  // within 24 hours. If the hourly job skips this run, the age rule below
  // catches it up.
  if (trigger === 'hourly' && now.getUTCHours() === DAILY_FULL_SYNC_UTC_HOUR)
    return 'full';
  if (
    !stored.lastFullSyncAt ||
    now.getTime() - stored.lastFullSyncAt.getTime() > FULL_SYNC_MAX_AGE_MS
  )
    return 'full';
  // Week Close: a week was scored since the last sync, so chops, finish order
  // and the final week's scores all need the whole season re-read.
  if (lastScoredWeek > stored.lastScoredWeek) return 'full';
  // The league is finishing: the final is being played, or has been scored,
  // or the season has not started and there is no Live Week at all.
  if (liveWeek === null || liveWeek >= GUILLOTINE_FINAL_WEEK) return 'full';
  return 'live-week';
}

/**
 * Two legs can carry the same transaction at the boundary. The first copy is
 * kept, as the insert's skipDuplicates always did.
 */
function uniqueTransactions(transactions: SleeperTransaction[]) {
  const byId = new Map<string, SleeperTransaction>();
  for (const t of transactions) {
    if (!byId.has(t.transaction_id)) byId.set(t.transaction_id, t);
  }
  return [...byId.values()];
}

/**
 * Owners found from the draft or the transactions who are not in the
 * league's users list. They have usually left the league, so their names are
 * looked up one by one.
 */
export function departedOwners(
  data: Pick<GuillotineSleeperData, 'rosters' | 'users' | 'picks'> & {
    transactions: SleeperTransaction[];
  },
): string[] {
  const owners = resolveRosterOwners(
    data.rosters,
    data.picks,
    uniqueTransactions(data.transactions),
  );
  const known = new Set(data.users.map(user => user.user_id));
  return [...new Set(owners.values())].filter(
    (owner): owner is string => !!owner && !known.has(owner),
  );
}

/**
 * Everything one sync writes for a league, worked out from what Sleeper sent
 * and what is stored. No database or Sleeper access, so it can be tested with
 * plain data.
 */
export function planGuillotineSync(
  sleeper: GuillotineSleeperData,
  stored: StoredGuillotineLeague,
  mode: GuillotineSyncMode = 'full',
) {
  const { info, rosters, draft, picks, projections } = sleeper;
  const { lastScoredWeek, throughWeek, weekNumbers, liveWeek } =
    syncWeeks(info);
  const scoringSettings = info.scoring_settings ?? {};
  const isFull = mode === 'full';

  /** Each stored team's row for a week, if it has one. */
  const storedRowsFor = (week: number) =>
    stored.teams.flatMap(team =>
      team.weekScores
        .filter(score => score.week === week)
        .map(score => ({ rosterId: team.rosterId, score })),
    );

  // In a Live-Week Sync, a fetched week missing a team that has a stored row
  // for it is a bad answer from Sleeper rather than a change: a team that
  // played a week never stops having played it. Its stored rows are kept, so
  // one broken request can't wipe a week. Counting rows would not catch it,
  // because Sleeper also sends rows for chopped teams, which have none stored.
  // A Full Sync replaces everything, as it always has.
  const keptWeekWarnings: string[] = [];
  const replacedWeeks = weeksToFetch(info, mode).filter(week => {
    if (isFull) return true;
    const fetched = sleeper.matchups.get(week) ?? [];
    if (fetched.length === 0) {
      keptWeekWarnings.push(
        `Sleeper sent no rows for week ${week}, so the stored scores were kept.`,
      );
      return false;
    }
    const missing = storedRowsFor(week)
      .map(({ rosterId }) => rosterId)
      .filter(rosterId => !fetched.some(row => row.roster_id === rosterId));
    if (missing.length > 0) {
      keptWeekWarnings.push(
        `Sleeper sent no week ${week} row for roster${
          missing.length === 1 ? '' : 's'
        } ${missing.join(', ')}, so the stored scores were kept.`,
      );
      return false;
    }
    return true;
  });

  // Fetched weeks come from Sleeper; the rest of the season from what is
  // stored, which only a Live-Week Sync leaves unfetched.
  const chopRows = new Map<number, ChopWeekRow[]>(
    weekNumbers.map(week => [
      week,
      replacedWeeks.includes(week)
        ? (sleeper.matchups.get(week) ?? []).map(row => ({
            rosterId: row.roster_id,
            points: row.points ?? 0,
            playerCount: row.players?.length ?? 0,
          }))
        : storedRowsFor(week).map(({ rosterId, score }) => ({
            rosterId,
            points: score.points,
            playerCount: score.players.length,
          })),
    ]),
  );

  const chops = resolveChops({
    format: stored.format,
    rosters: rosters.map(roster => ({
      rosterId: roster.roster_id,
      eliminated: roster.settings?.eliminated ?? null,
      hasPlayers: (roster.players?.length ?? 0) > 0,
    })),
    weeks: chopRows,
    lastScoredWeek,
  });

  // Counted twice, a transaction would weigh double in picking a roster's
  // owner from its moves.
  const transactions = uniqueTransactions(sleeper.transactions);
  const ownerByRoster = resolveRosterOwners(rosters, picks, transactions);
  const nameByOwner = new Map(
    [...sleeper.users, ...sleeper.departedUsers].map(user => [
      user.user_id,
      user.display_name ?? user.username,
    ]),
  );

  // The draft's own slot for each roster, so the board lines up with the
  // picks, which are filed by roster. Then the owner's slot, and the
  // first-round pick only for a draft Sleeper has no order for: a traded first
  // would give one roster two slots and leave another with none.
  const rosterSlot = new Map<number, number>();
  for (const [slot, rosterId] of Object.entries(
    draft?.slot_to_roster_id ?? {},
  )) {
    if (rosterId !== null) rosterSlot.set(rosterId, Number(slot));
  }
  const firstRoundSlot = new Map<number, number>();
  for (const pick of picks) {
    if (pick.round === 1 && !firstRoundSlot.has(pick.roster_id)) {
      firstRoundSlot.set(pick.roster_id, pick.pick_no);
    }
  }
  const draftSlotFor = (rosterId: number, ownerId: string | null) =>
    rosterSlot.get(rosterId) ??
    (ownerId ? draft?.draft_order?.[ownerId] : undefined) ??
    firstRoundSlot.get(rosterId) ??
    null;

  // If this sync could not load projections, keep the ones the last sync
  // stored for the live week rather than wiping them: one failed request
  // would otherwise project every starter yet to play at zero, and reorder
  // the chop line around it until the next sync.
  const keptProjections = new Map<string, number>();
  if (liveWeek && !projections) {
    for (const { score: row } of storedRowsFor(liveWeek)) {
      row.starters.forEach((starter, index) => {
        const projection = row.starterProjections[index];
        if (projection !== undefined) keptProjections.set(starter, projection);
      });
    }
  }
  const projectStarter = (starter: string | null) => {
    if (!starter) return 0;
    if (projections)
      return scoreProjection(projections[starter], scoringSettings);
    return keptProjections.get(starter) ?? 0;
  };

  const storedByRoster = new Map(stored.teams.map(t => [t.rosterId, t]));
  const ownerFields = (rosterId: number, ownerId: string | null) => {
    // A roster nobody can be found for is assigned a member by hand on the
    // admin page, and a resync must not wipe that.
    if (!ownerId)
      return isFull ? { sleeperOwnerId: null, sleeperDisplayName: null } : {};
    // A Live-Week Sync fetches no users list, so the name is the stored one
    // until the next Full Sync, or none if the roster changed hands.
    const nameOf = () => {
      if (isFull) return nameByOwner.get(ownerId) ?? null;
      const kept = storedByRoster.get(rosterId);
      return kept?.sleeperOwnerId === ownerId ? kept.sleeperDisplayName : null;
    };
    return {
      sleeperOwnerId: ownerId,
      sleeperDisplayName: nameOf(),
      userId: stored.ownerToUserId.get(ownerId) ?? null,
    };
  };

  const teams = rosters.map(roster => {
    // Working an owner out from the draft and the transactions needs the
    // whole season, so a Live-Week Sync takes only Sleeper's own owner and
    // otherwise keeps the stored one.
    const ownerId = isFull
      ? ownerByRoster.get(roster.roster_id) ?? null
      : roster.owner_id;
    const choppedWeek = chops.choppedWeek.get(roster.roster_id) ?? null;
    const data = {
      ...ownerFields(roster.roster_id, ownerId),
      // A Live-Week Sync does not fetch the draft, so the stored slot stays.
      ...(isFull ? { draftSlot: draftSlotFor(roster.roster_id, ownerId) } : {}),
      choppedWeek,
      finish: chops.finish.get(roster.roster_id) ?? null,
      waiverBudgetUsed: roster.settings?.waiver_budget_used ?? 0,
    };

    // Only the weeks the team was alive for: afterwards Sleeper keeps
    // reporting an empty roster scoring zero, which is not a score.
    const lastWeek = choppedWeek ?? throughWeek;
    const weekScores = replacedWeeks
      .filter(week => week <= lastWeek)
      .flatMap(week => {
        const row = sleeper.matchups
          .get(week)
          ?.find(r => r.roster_id === roster.roster_id);
        if (!row) return [];
        const starters = weekStarters({
          matchupStarters: row.starters,
          rosterStarters: roster.starters,
          isLiveWeek: week === liveWeek,
        });
        return [
          {
            week,
            points: row.points ?? 0,
            starters,
            startingPlayerPoints: (row.starters_points ?? []).map(p => p ?? 0),
            players: row.players ?? [],
            starterProjections:
              week === liveWeek
                ? starters.map(s => projectStarter(s === '0' ? null : s))
                : [],
          },
        ];
      });

    return { rosterId: roster.roster_id, data, weekScores };
  });

  const warnings = [...keptWeekWarnings, ...chops.warnings];
  if (sleeper.projectionError) {
    warnings.push(
      `Week ${liveWeek} projections could not be loaded (${sleeper.projectionError}), so the chop line shows points only.`,
    );
  }

  return {
    league: {
      name: info.name,
      ...(isFull ? { sleeperDraftId: draft?.draft_id ?? null } : {}),
      teamCount: info.total_rosters ?? rosters.length,
      waiverBudget: info.settings?.waiver_budget ?? 0,
      scoringSettings: info.scoring_settings ?? undefined,
      lastScoredWeek,
      isComplete: chops.championRosterId !== null,
    },
    teams,
    transactions: transactions.map(t => ({
      sleeperTransactionId: t.transaction_id,
      type: t.type,
      status: t.status,
      leg: t.leg,
      rosterIds: t.roster_ids,
      adds: t.adds ?? undefined,
      drops: t.drops ?? undefined,
      bid: t.settings?.waiver_bid ?? null,
      seq: t.settings?.seq ?? null,
      notes: t.metadata?.notes ?? null,
      processedAt: new Date(t.status_updated),
    })),
    mode,
    /** The weeks whose stored scores this plan replaces. */
    replacedWeeks,
    draftPicks: picks.map(pick => ({
      pickNo: pick.pick_no,
      round: pick.round,
      rosterId: pick.roster_id,
      sleeperId: pick.player_id,
    })),
    warnings,
  };
}

export type GuillotineSyncPlan = ReturnType<typeof planGuillotineSync>;
