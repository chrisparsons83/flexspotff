import { bestBallLineup } from '~/libs/sleeper/best-ball';
import type {
  SleeperLeagueInfoJson,
  SleeperMatchupJson,
} from '~/libs/sleeper/schemas';

/** How a league's weeks are scored, which best ball changes. */
export type D12LeagueLineup = {
  bestBall: boolean;
  /**
   * Sleeper calls the league best ball but gave us no roster shape to optimise
   * into, so `bestBall` is off and weeks fall back to the frozen-starters total
   * this module exists to replace. Reported rather than stored quietly.
   */
  bestBallUnscorable: boolean;
  /**
   * Sleeper's `best_ball` setting before the roster-shape check. A stored
   * league keeps this rather than the effective flag, so a league that was
   * unscorable when fetched can still be reported as such on later runs.
   */
  declaredBestBall: boolean;
  /** `roster_positions`, so we know which slots a best-ball lineup has to fill. */
  rosterPositions: string[];
  /**
   * Sleeper player ID -> position, or null for an ID we looked up and have no
   * position for. Cached here so syncing several weeks of one league costs one
   * player lookup rather than one per week.
   */
  positionBySleeperId: Map<string, string | null>;
};

/**
 * Reads the scoring shape of a D12 league off Sleeper's league info.
 *
 * Pure, so a stored league can be rebuilt through the same shape and scored
 * identically. Callers syncing several weeks of one league should fetch this
 * once and pass it in - it never changes mid-season.
 */
export function lineupFromLeagueInfo(
  info: SleeperLeagueInfoJson,
): D12LeagueLineup {
  return buildLineup(
    info.settings?.best_ball === 1,
    info.roster_positions ?? [],
  );
}

function buildLineup(
  declaredBestBall: boolean,
  rosterPositions: string[],
): D12LeagueLineup {
  return {
    // Best ball needs a roster shape to optimise into. Without one we can only
    // fall back to what Sleeper reports, which is the pre-fix behaviour.
    bestBall: declaredBestBall && rosterPositions.length > 0,
    bestBallUnscorable: declaredBestBall && rosterPositions.length === 0,
    declaredBestBall,
    rosterPositions,
    positionBySleeperId: new Map(),
  };
}

/** The lineup settings and roster owners a D12 league has stored. */
export type StoredD12Lineup = {
  rosterPositions: string[];
  /** Sleeper's `best_ball` setting, as stored from a fetch. */
  bestBall: boolean;
  /** Sleeper roster ID -> Sleeper owner ID, or null if never stored. */
  rosterOwners: Record<string, string> | null;
  refreshedAt: Date | null;
};

/** How long a live run may use stored settings and owners before re-reading them. */
export const D12_LINEUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * What started a D12 sync: the score monitor's five-minute run, the weekly
 * Full Sync, or an admin pressing Sync or Resync.
 */
export type D12SyncTrigger = 'live' | 'full-sync' | 'admin';

/**
 * Whether a stored lineup can stand in for a fresh fetch. Both halves have to
 * be there: settings without owners can't credit a score to a member.
 */
export function isStoredD12LineupFresh(
  stored: StoredD12Lineup,
  now: Date,
): boolean {
  if (!stored.refreshedAt || !stored.rosterOwners) return false;
  // A league with no owned rosters scores nothing, so empty counts as missing
  // and the next run looks again.
  if (Object.keys(stored.rosterOwners).length === 0) return false;
  return now.getTime() - stored.refreshedAt.getTime() <= D12_LINEUP_MAX_AGE_MS;
}

/**
 * Whether a run should read a league's settings and owners from storage or ask
 * Sleeper. A live run reads them while they are under a day old; the weekly
 * Full Sync and an admin sync always re-read them, so a roster takeover or a
 * lineup change can't outlive an admin's visit.
 */
export function chooseD12LineupSource({
  stored,
  trigger,
  now,
}: {
  stored: StoredD12Lineup;
  trigger: D12SyncTrigger;
  now: Date;
}): 'stored' | 'sleeper' {
  if (trigger !== 'live') return 'sleeper';
  return isStoredD12LineupFresh(stored, now) ? 'stored' : 'sleeper';
}

/** Rebuilds the scoring shape from what a previous fetch stored. */
export function lineupFromStored(stored: StoredD12Lineup): D12LeagueLineup {
  return buildLineup(stored.bestBall, stored.rosterPositions);
}

/** Reads the roster-to-owner mapping out of its stored JSON form. */
export function parseStoredRosterOwners(
  value: unknown,
): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const owners: Record<string, string> = {};
  for (const [rosterId, ownerId] of Object.entries(value)) {
    if (typeof ownerId === 'string') owners[rosterId] = ownerId;
  }
  return owners;
}

/** Sleeper roster IDs back to the owner IDs the member table is keyed on. */
export function rosterOwnersFromStored(
  owners: Record<string, string> | null,
): Map<number, string> {
  const rosterToOwner = new Map<number, string>();
  if (!owners) return rosterToOwner;

  for (const [rosterId, ownerId] of Object.entries(owners)) {
    const id = Number(rosterId);
    if (Number.isInteger(id)) rosterToOwner.set(id, ownerId);
  }
  return rosterToOwner;
}

/** How one roster's week is scored, and what about it could not be settled. */
export type D12MatchupScore = {
  points: number | null;
  starters: string[];
  startingPlayerPoints: number[];
  /** Best-ball players Sleeper sent without a position on record. */
  unplaceable: string[];
  /** Roster slots the best-ball lineup did not recognise. */
  unknownSlots: string[];
  /** Sleeper is best ball but sent no `players_points`, so the fallback was used. */
  missingPlayersPoints: boolean;
};

/**
 * Scores one roster's week the way the league's settings say.
 *
 * Pure, so the same matchup can be scored from fetched settings and from
 * stored ones and the two totals compared.
 */
export function scoreD12Matchup(
  matchup: SleeperMatchupJson[number],
  lineup: D12LeagueLineup,
): D12MatchupScore {
  // Sleeper's `points` is the frozen starters' total, not the best-ball
  // optimum its own UI shows, so a best-ball league is scored here instead -
  // but only when Sleeper actually returned the whole roster's points.
  // Optimising an absent `players_points` would score the roster 0 and
  // overwrite a good stored score with it, so that case falls back too.
  const playersPoints = matchup.players_points ?? {};
  const hasPlayersPoints = Object.keys(playersPoints).length > 0;

  if (lineup.bestBall && hasPlayersPoints) {
    const optimal = bestBallLineup({
      rosterPositions: lineup.rosterPositions,
      playersPoints,
      positionBySleeperId: lineup.positionBySleeperId,
    });
    return {
      points: optimal.points,
      starters: optimal.starters,
      startingPlayerPoints: optimal.startingPlayerPoints,
      unplaceable: optimal.unplaceable,
      unknownSlots: optimal.unknownSlots,
      missingPlayersPoints: false,
    };
  }

  return {
    points: matchup.points,
    starters: (matchup.starters ?? []).map(starter => starter ?? '0'),
    startingPlayerPoints: (matchup.starters_points ?? []).map(
      points => points ?? 0,
    ),
    unplaceable: [],
    unknownSlots: [],
    missingPlayersPoints: lineup.bestBall,
  };
}
