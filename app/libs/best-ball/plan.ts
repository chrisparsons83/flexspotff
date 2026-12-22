import {
  BEST_BALL_FINAL_WEEK,
  isSeasonComplete,
  rankByPointsFor,
  resolveRosterOwners,
  roundPoints,
  weeksToSync,
} from './views';
import { bestBallLineup } from '~/libs/sleeper/best-ball';
import type {
  SleeperBestBallDraftPicksJson,
  SleeperDraftListJson,
  SleeperGuillotineRostersJson,
  SleeperLeagueInfoJson,
  SleeperMatchupJson,
} from '~/libs/sleeper/schemas';

type SleeperAccount = {
  user_id: string;
  username?: string | null;
  display_name?: string | null;
};

/** What a sync fetched from Sleeper for one league. */
export type BestBallSleeperData = {
  info: SleeperLeagueInfoJson;
  rosters: SleeperGuillotineRostersJson;
  users: SleeperAccount[];
  /** Owners missing from the users list, looked up one by one. */
  departedUsers: SleeperAccount[];
  draft: SleeperDraftListJson[number] | undefined;
  /** Every week in syncWeeks, by week. */
  matchups: Map<number, SleeperMatchupJson>;
  picks: SleeperBestBallDraftPicksJson;
  /** Sleeper player ID -> position, from the draft picks and player table. */
  positionBySleeperId: Map<string, string | null>;
};

/** What a sync reads from the database for one league. */
export type StoredBestBallLeague = {
  /** Sleeper owner ID -> member. */
  ownerToUserId: Map<string, string>;
  /**
   * What the last sync stored. A Live-Week Sync keeps the weeks and owners it
   * did not fetch from here.
   */
  teams: {
    rosterId: number;
    sleeperOwnerId: string | null;
    sleeperDisplayName: string | null;
    weekScores: StoredBestBallWeek[];
  }[];
};

export type StoredBestBallWeek = {
  week: number;
  points: number;
  starters: string[];
  startingPlayerPoints: number[];
};

/** The weeks a sync asks Sleeper for, worked out from its league info. */
export function syncWeeks(info: SleeperLeagueInfoJson) {
  const lastScoredWeek = Math.min(
    info.settings?.last_scored_leg ?? 0,
    BEST_BALL_FINAL_WEEK,
  );
  const throughWeek = weeksToSync({ status: info.status, lastScoredWeek });
  return {
    lastScoredWeek,
    throughWeek,
    weekNumbers: Array.from({ length: throughWeek }, (_, i) => i + 1),
    // The week still being played, if there is one.
    liveWeek: throughWeek > lastScoredWeek ? throughWeek : null,
  };
}

/**
 * The weeks a sync fetches matchups for. A Live-Week Sync only ever needs the
 * Live Week and the week before it: last week's stat corrections still land
 * there.
 */
export function weeksToFetch(
  info: SleeperLeagueInfoJson,
  mode: BestBallSyncMode,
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
export type BestBallSyncMode = 'full' | 'live-week';

/**
 * What started a sync: the score monitor's five-minute run, the hourly job,
 * or an admin pressing Sync or Resync.
 */
export type BestBallSyncTrigger = 'monitor' | 'hourly' | 'admin';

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
  trigger: BestBallSyncTrigger;
  now: Date;
}): BestBallSyncMode {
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
  // Week Close: a week was scored since the last sync, so the whole season
  // needs re-reading.
  if (lastScoredWeek > stored.lastScoredWeek) return 'full';
  // The league is finishing: the final is being played, or has been scored,
  // or the season has not started and there is no Live Week at all.
  if (liveWeek === null || liveWeek >= BEST_BALL_FINAL_WEEK) return 'full';
  return 'live-week';
}

/**
 * Owners found from the draft who are not in the league's users list. They
 * have usually left the league, so their names are looked up one by one.
 */
export function departedOwners(
  data: Pick<BestBallSleeperData, 'rosters' | 'picks' | 'users'>,
): string[] {
  const owners = resolveRosterOwners(data.rosters, data.picks);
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
export function planBestBallSync(
  sleeper: BestBallSleeperData,
  stored: StoredBestBallLeague,
  mode: BestBallSyncMode = 'full',
) {
  const { info, rosters, draft, picks, positionBySleeperId } = sleeper;
  const { lastScoredWeek, weekNumbers } = syncWeeks(info);
  const isFull = mode === 'full';
  const isComplete = isSeasonComplete({
    status: info.status,
    lastScoredLeg: info.settings?.last_scored_leg ?? 0,
  });

  /** Each stored team's row for a week, if it has one. */
  const storedRowsFor = (week: number) =>
    stored.teams.flatMap(team =>
      team.weekScores
        .filter(score => score.week === week)
        .map(score => ({ rosterId: team.rosterId, score })),
    );

  // In a Live-Week Sync, a fetched week missing a team that has a stored row
  // for it is a bad answer from Sleeper rather than a change. Its stored rows
  // are kept, so one broken request can't wipe a week. A Full Sync replaces
  // everything, as it always has.
  const keptWeekWarnings: string[] = [];
  /**
   * The week in progress before its first kickoff: every roster on zero,
   * which is no score yet rather than a score of nothing.
   */
  const isUnplayed = (week: number) =>
    week > lastScoredWeek &&
    (sleeper.matchups.get(week) ?? []).every(row =>
      Object.values(row.players_points ?? {}).every(p => !p),
    );
  const replacedWeeks = weeksToFetch(info, mode).filter(week => {
    if (isFull) return true;
    const fetched = sleeper.matchups.get(week) ?? [];
    if (
      fetched.length > 0 &&
      isUnplayed(week) &&
      storedRowsFor(week).length > 0
    ) {
      keptWeekWarnings.push(
        `Sleeper sent only zero scores for week ${week}, so the stored scores were kept.`,
      );
      return false;
    }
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

  const rosterPositions = info.roster_positions ?? [];
  const warnings = [...keptWeekWarnings];
  if (rosterPositions.length === 0 && weekNumbers.length > 0) {
    warnings.push(
      'Sleeper sent no roster positions, so weeks were scored from its own starters instead of best ball.',
    );
  }
  const unplaceable = new Set<string>();
  const unknownSlots = new Set<string>();

  // Roster ID -> its week scores for the weeks this sync replaces.
  const scoresByRoster = new Map<
    number,
    {
      week: number;
      points: number;
      starters: string[];
      startingPlayerPoints: number[];
    }[]
  >();
  for (const week of replacedWeeks) {
    const rows = sleeper.matchups.get(week) ?? [];
    if (isUnplayed(week)) continue;
    for (const row of rows) {
      let score;
      if (rosterPositions.length > 0 && row.players_points) {
        const lineup = bestBallLineup({
          rosterPositions,
          playersPoints: row.players_points,
          positionBySleeperId,
        });
        lineup.unplaceable.forEach(p => unplaceable.add(p));
        lineup.unknownSlots.forEach(s => unknownSlots.add(s));
        score = {
          week,
          points: lineup.points,
          starters: lineup.starters,
          startingPlayerPoints: lineup.startingPlayerPoints,
        };
      } else {
        score = {
          week,
          points: row.points ?? 0,
          starters: (row.starters ?? []).map(s => s ?? '0'),
          startingPlayerPoints: (row.starters_points ?? []).map(p => p ?? 0),
        };
      }
      const list = scoresByRoster.get(row.roster_id) ?? [];
      list.push(score);
      scoresByRoster.set(row.roster_id, list);
    }
  }
  if (unplaceable.size > 0) {
    warnings.push(
      `${
        unplaceable.size
      } player(s) scored but have no position on record, so their points were left out: ${[
        ...unplaceable,
      ].join(', ')}. Syncing NFL players should fix this.`,
    );
  }
  if (unknownSlots.size > 0) {
    warnings.push(
      `Unrecognised lineup slot(s) ${[...unknownSlots].join(
        ', ',
      )} were left empty, so totals are low.`,
    );
  }

  const ownerByRoster = isFull ? resolveRosterOwners(rosters, picks) : null;
  const nameByOwner = new Map(
    [...sleeper.users, ...sleeper.departedUsers].map(user => [
      user.user_id,
      user.display_name ?? user.username,
    ]),
  );

  const slotByRoster = new Map<number, number>();
  for (const pick of picks) {
    if (pick.round === 1) slotByRoster.set(pick.roster_id, pick.draft_slot);
  }
  const draftSlotFor = (rosterId: number, ownerId: string | null) =>
    (ownerId ? draft?.draft_order?.[ownerId] : undefined) ??
    slotByRoster.get(rosterId) ??
    null;

  const storedByRoster = new Map(stored.teams.map(t => [t.rosterId, t]));
  const ownerFields = (rosterId: number, ownerId: string | null) => {
    if (isFull) {
      return {
        sleeperOwnerId: ownerId,
        sleeperDisplayName: ownerId ? nameByOwner.get(ownerId) ?? null : null,
        // A roster nobody can be found for is assigned a member by hand on
        // the admin page, and a resync must not wipe that.
        ...(ownerId
          ? { userId: stored.ownerToUserId.get(ownerId) ?? null }
          : {}),
      };
    }
    if (!ownerId) return {};
    // A Live-Week Sync fetches no users list, so the name is the stored one
    // until the next Full Sync, or none if the roster changed hands.
    const kept = storedByRoster.get(rosterId);
    return {
      sleeperOwnerId: ownerId,
      sleeperDisplayName:
        kept?.sleeperOwnerId === ownerId ? kept.sleeperDisplayName : null,
      userId: stored.ownerToUserId.get(ownerId) ?? null,
    };
  };

  const combinedWeeks = new Map<number, { week: number; points: number }[]>();
  for (const roster of rosters) {
    const kept = (storedByRoster.get(roster.roster_id)?.weekScores ?? [])
      .filter(score => !replacedWeeks.includes(score.week))
      .map(({ week, points }) => ({ week, points }));
    const fetched = (scoresByRoster.get(roster.roster_id) ?? []).map(
      ({ week, points }) => ({ week, points }),
    );
    combinedWeeks.set(
      roster.roster_id,
      [...kept, ...fetched].sort((a, b) => a.week - b.week),
    );
  }

  const totals = rosters.map(roster => ({
    rosterId: roster.roster_id,
    pointsFor: roundPoints(
      (combinedWeeks.get(roster.roster_id) ?? []).reduce(
        (sum, score) => sum + score.points,
        0,
      ),
    ),
  }));
  const finishByRoster = new Map(
    isFull && isComplete
      ? rankByPointsFor(totals).map(t => [t.rosterId, t.rank] as const)
      : [],
  );
  const pointsByRoster = new Map(totals.map(t => [t.rosterId, t.pointsFor]));

  const teams = rosters.map(roster => {
    const ownerId = isFull
      ? ownerByRoster?.get(roster.roster_id) ?? null
      : roster.owner_id;
    const data = {
      ...ownerFields(roster.roster_id, ownerId),
      // A Live-Week Sync does not fetch the draft, so the stored slot stays.
      ...(isFull ? { draftSlot: draftSlotFor(roster.roster_id, ownerId) } : {}),
      pointsFor: pointsByRoster.get(roster.roster_id) ?? 0,
      // Finish is only settled by a Full Sync of a complete season.
      ...(isFull
        ? { finish: finishByRoster.get(roster.roster_id) ?? null }
        : {}),
    };
    return {
      rosterId: roster.roster_id,
      data,
      weekScores: scoresByRoster.get(roster.roster_id) ?? [],
    };
  });

  return {
    league: {
      name: info.name,
      ...(isFull ? { sleeperDraftId: draft?.draft_id ?? null } : {}),
      teamCount: info.total_rosters ?? rosters.length,
      lastScoredWeek,
      ...(isFull ? { isComplete } : {}),
    },
    teams,
    mode,
    /** The weeks whose stored scores this plan replaces. */
    replacedWeeks,
    draftPicks: isFull
      ? picks.map(pick => {
          const name = [pick.metadata?.first_name, pick.metadata?.last_name]
            .filter(Boolean)
            .join(' ');
          return {
            pickNo: pick.pick_no,
            round: pick.round,
            draftSlot: pick.draft_slot,
            rosterId: pick.roster_id,
            sleeperId: pick.player_id,
            position: pick.metadata?.position || '?',
            playerName: name || pick.player_id,
            nflTeam: pick.metadata?.team || null,
          };
        })
      : [],
    warnings,
  };
}

export type BestBallSyncPlan = ReturnType<typeof planBestBallSync>;
