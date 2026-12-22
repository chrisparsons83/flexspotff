import {
  ELIMINATION_ROUNDS,
  FINAL_ROUND,
  hasUndecidedGame,
  readPathResults,
  settleFromScores,
  type PathResult,
} from './eliminations';
import { errorMessage } from './errors';
import {
  PACIFIC,
  PlayoffWeeks,
  type WeekProblem,
} from './playoff-weeks.server';
import { DateTime } from 'luxon';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import {
  getLeagueBracket,
  getLeagueMatchups,
  getRosterSettings,
} from '~/libs/sleeper/api.server';
import {
  lockRoster,
  REPLACE_TOKEN_STEPS,
  SleeperCommissionerError,
  sleeperWritesOffReason,
} from '~/libs/sleeper/commissioner.server';
import type { GetLeaguesByYearElement } from '~/models/league.server';
import { getLeaguesByYear } from '~/models/league.server';
import type {
  RosterLock,
  RosterLockAlertKey,
} from '~/models/rosterLock.server';
import {
  getRosterLocks,
  markBackInContentionAlerted,
  recordRosterLock,
  recordRosterLockAlerts,
  withoutAlertedRosterLocks,
} from '~/models/rosterLock.server';
import { getCurrentSeason } from '~/models/season.server';
import {
  historicalPlayoffWeekStart,
  isUsablePlayoffWeekStart,
} from '~/utils/seasonStructure';

type League = GetLeaguesByYearElement;

/** A problem worth an alert, keyed so the same one is not posted every run. */
type Failure = RosterLockAlertKey & { text: string; unauthorized: boolean };

type LeagueTeam = { league: string; team: string };

/**
 * What each alert is remembered by. The prefixes keep one kind of alert from
 * hiding another about the same league or team.
 */
const alertKey = {
  locked: (leagueId: string, rosterId: number) =>
    `locked:${leagueId}:${rosterId}`,
  undecided: (leagueId: string) => `undecided:${leagueId}`,
  // A rejected token fails every team the same way, so it is one failure.
  token: () => 'token',
  nflWeek: (kind: WeekProblem['kind']) => `nfl-week:${kind}`,
  league: (leagueId: string, kind: string) => `league:${leagueId}:${kind}`,
  team: (leagueId: string, rosterId: number, kind: string) =>
    `team:${leagueId}:${rosterId}:${kind}`,
};

/** What one run found, gathered across leagues so each alert posts once. */
type Findings = {
  lockedCount: number;
  alreadyLocked: number;
  /** Every recorded lock, so one whose alert did not go out is posted later. */
  locked: (RosterLockAlertKey & LeagueTeam)[];
  backInContention: (LeagueTeam & { id: RosterLock['id'] })[];
  undecided: (RosterLockAlertKey & { league: string })[];
  failures: Failure[];
};

export type RosterLockReport = {
  message: string;
  warnings: string[];
  errors: string[];
};

/**
 * Locks the Sleeper roster of every team that can no longer win its league or
 * finish as the sacko, in the current season's main leagues.
 *
 * Sleeper's bracket decides who is out, or, for a game Sleeper has not settled
 * yet, that round's final scores do. A round only counts once every NFL game of
 * its week is complete. Each lock is recorded, and a recorded team is
 * never locked again, so a commissioner can unlock one by hand. Nothing here
 * unlocks a team.
 *
 * Every run works from all the finished rounds rather than the latest, so it
 * picks up whatever an earlier one missed or failed on.
 */
export async function lockEliminatedTeams({
  now = new Date(),
  scheduled = false,
}: {
  now?: Date;
  /** Started by the cron rather than "Run Now", so it keeps to its hours. */
  scheduled?: boolean;
} = {}): Promise<RosterLockReport> {
  const nothing = (message: string): RosterLockReport => ({
    message,
    warnings: [],
    errors: [],
  });

  const off = sleeperWritesOffReason();
  if (off) return nothing(`No rosters locked: ${off}`);
  if (scheduled && isBeforeMondayEvening(now)) {
    return nothing('Waiting for Monday evening');
  }

  const season = await getCurrentSeason();
  if (!season) return nothing('No current season');

  const findings: Findings = {
    lockedCount: 0,
    alreadyLocked: 0,
    locked: [],
    backInContention: [],
    undecided: [],
    failures: [],
  };
  const weeks = new PlayoffWeeks(season.year, now);

  let leaguesChecked = 0;
  for (const league of await getLeaguesByYear(season.year)) {
    const firstWeek = isUsablePlayoffWeekStart(league.playoffWeekStart)
      ? league.playoffWeekStart
      : historicalPlayoffWeekStart(league.year);
    const weekOf = (round: number) => firstWeek + round - 1;

    // The finals' last game has started, so there is nobody left to lock.
    if (await weeks.allGamesKickedOff(weekOf(FINAL_ROUND))) continue;
    const rounds: number[] = [];
    for (const round of ELIMINATION_ROUNDS) {
      if (await weeks.isFinished(weekOf(round))) rounds.push(round);
    }
    if (rounds.length === 0) continue;

    leaguesChecked++;
    const latestRound = Math.max(...rounds);
    const week = weekOf(latestRound);
    await checkLeague({
      league,
      rounds,
      weekOf,
      undecidedIsLate: await weeks.isPastDeadline(week),
      findings,
    });
  }

  for (const { week, kind, text } of weeks.problems) {
    findings.failures.push({
      year: season.year,
      week,
      key: alertKey.nflWeek(kind),
      text,
      unauthorized: false,
    });
  }

  const warnings = await postAlerts(findings);
  const errors = findings.failures.map(failure => failure.text);

  if (leaguesChecked === 0 && errors.length === 0) {
    return nothing('No playoff round to lock rosters for');
  }
  const message = [
    `${findings.lockedCount} locked`,
    findings.alreadyLocked && `${findings.alreadyLocked} already locked`,
    errors.length && `${errors.length} failed`,
  ]
    .filter(Boolean)
    .join(', ');
  return { message: `Roster locks: ${message}`, warnings, errors };
}

/** The cron covers all of Monday, since one expression can't start at 5pm. */
function isBeforeMondayEvening(now: Date) {
  const pacific = DateTime.fromJSDate(now).setZone(PACIFIC);
  return pacific.weekday === 1 && pacific.hour < 17;
}

async function checkLeague({
  league,
  rounds,
  weekOf,
  undecidedIsLate,
  findings,
}: {
  league: League;
  rounds: number[];
  /** The NFL week a round is played in. */
  weekOf: (round: number) => number;
  undecidedIsLate: boolean;
  findings: Findings;
}) {
  const { year } = league;
  const latestRound = Math.max(...rounds);
  const week = weekOf(latestRound);
  const fail = (
    keyFor: (kind: string) => string,
    name: string,
    error: unknown,
  ) => {
    const kind =
      error instanceof SleeperCommissionerError ? error.kind : 'error';
    const unauthorized = kind === 'unauthorized';
    findings.failures.push({
      year,
      week,
      key: unauthorized ? alertKey.token() : keyFor(kind),
      text: `${name}: ${errorMessage(error)}`,
      unauthorized,
    });
  };

  try {
    const [winners, losers, matchups] = await Promise.all([
      getLeagueBracket(league.sleeperLeagueId, 'WINNERS'),
      getLeagueBracket(league.sleeperLeagueId, 'LOSERS'),
      Promise.all(
        rounds.map(round =>
          getLeagueMatchups(league.sleeperLeagueId, weekOf(round)),
        ),
      ),
    ]);
    // Sleeper fills a round's result in after its week, so the final scores
    // decide any game it has not settled yet.
    const scoresByRound = new Map(
      rounds.map((round, i) => [round, matchups[i]] as const),
    );
    const brackets = settleFromScores(
      { WINNERS: winners, LOSERS: losers },
      scoresByRound,
    );
    const { eliminated, advanced } = readPathResults(brackets, rounds);
    const locks = await getRosterLocks(league.id);

    if (undecidedIsLate && hasUndecidedGame(brackets, latestRound)) {
      findings.undecided.push({
        year,
        week,
        key: alertKey.undecided(league.id),
        league: league.name,
      });
    }

    for (const lock of locks) {
      if (lock.backInContentionAlertedAt) continue;
      if (eliminated.some(team => team.rosterId === lock.rosterId)) continue;
      const nowAdvances = advanced.some(
        team =>
          team.rosterId === lock.rosterId &&
          team.bracket === lock.bracket &&
          team.round === lock.round,
      );
      if (nowAdvances) {
        findings.backInContention.push({
          id: lock.id,
          league: league.name,
          team: teamName(league, lock.rosterId),
        });
      }
    }

    const lockAlert = ({
      rosterId,
      round,
    }: Pick<PathResult, 'rosterId' | 'round'>) => ({
      year,
      week: weekOf(round),
      key: alertKey.locked(league.id, rosterId),
      league: league.name,
      team: teamName(league, rosterId),
    });
    findings.locked.push(...locks.map(lockAlert));

    const recorded = new Set(locks.map(lock => lock.rosterId));
    for (const team of eliminated) {
      if (recorded.has(team.rosterId)) continue;
      const name = teamName(league, team.rosterId);
      try {
        if (await lockTeam(league, team)) {
          findings.lockedCount++;
          findings.locked.push(lockAlert(team));
        } else {
          findings.alreadyLocked++;
          // Not this job's lock, so there is nothing to announce.
          await recordRosterLockAlerts([lockAlert(team)]);
        }
      } catch (error) {
        fail(
          kind => alertKey.team(league.id, team.rosterId, kind),
          `${league.name}, ${name}`,
          error,
        );
      }
    }
  } catch (error) {
    fail(kind => alertKey.league(league.id, kind), league.name, error);
  }
}

/**
 * Locks one team and records it. Returns false for a team Sleeper already had
 * locked, which is recorded without a write.
 */
async function lockTeam(
  league: League,
  { rosterId, bracket, round }: PathResult,
) {
  // Read for each team, not once for the league: every setting is sent back, so
  // an older copy could undo a change made in between.
  const rosters = await getRosterSettings(league.sleeperLeagueId);
  const settings = rosters.find(
    roster => roster.roster_id === rosterId,
  )?.settings;
  if (!settings) throw new Error('Sleeper returned no settings for the roster');

  const wasLocked = settings.locked === 1;
  if (!wasLocked) await lockRoster(league.sleeperLeagueId, rosterId, settings);
  await recordRosterLock({ leagueId: league.id, rosterId, bracket, round });
  return !wasLocked;
}

const teamName = (league: League, rosterId: number) =>
  league.teams.find(team => team.rosterId === rosterId)?.user?.discordName ??
  `Roster ${rosterId}`;

/**
 * Posts what the run found, one message per kind. What must not repeat is only
 * marked once Discord has it, so an alert that did not go out is tried again on
 * the next run. Returns a warning for each one that failed.
 */
async function postAlerts(findings: Findings): Promise<string[]> {
  const warnings: string[] = [];
  const post = async (content: string) => {
    try {
      const result = await postAdminAlert(content);
      if (result.status === 'skipped') console.warn(result.reason);
      return result.status === 'posted';
    } catch (error) {
      warnings.push(`Admin alert failed: ${errorMessage(error)}`);
      return false;
    }
  };

  const locked = await withoutAlertedRosterLocks(findings.locked);
  if (locked.length > 0) {
    const posted = await post(
      `**Rosters locked** for eliminated teams:\n${listByLeague(locked)}`,
    );
    if (posted) await recordRosterLockAlerts(locked);
  }

  const { backInContention } = findings;
  if (backInContention.length > 0) {
    const posted = await post(
      `**Locked teams back in contention** after a result changed. Their rosters have not been unlocked, so check them in Sleeper:\n${listByLeague(
        backInContention,
      )}`,
    );
    if (posted) {
      await markBackInContentionAlerted(backInContention.map(({ id }) => id));
    }
  }

  const undecided = await withoutAlertedRosterLocks(findings.undecided);
  if (undecided.length > 0) {
    const posted = await post(
      `**Playoff games still undecided** in Sleeper, so their teams cannot be locked before waivers run: ${undecided
        .map(({ league, week }) => `${league} (week ${week})`)
        .join(', ')}`,
    );
    if (posted) await recordRosterLockAlerts(undecided);
  }

  const failures = await withoutAlertedRosterLocks(findings.failures);
  if (failures.length > 0) {
    const lines = failures
      .filter(failure => !failure.unauthorized)
      .map(failure => `- ${failure.text}`);
    if (failures.some(failure => failure.unauthorized)) {
      lines.push(
        '- Sleeper rejected the token, so no roster can be locked.',
        REPLACE_TOKEN_STEPS,
      );
    }
    const posted = await post(
      `**Roster locks failed.** The next run tries again:\n${lines.join('\n')}`,
    );
    if (posted) await recordRosterLockAlerts(failures);
  }

  return warnings;
}

function listByLeague(teams: LeagueTeam[]) {
  const byLeague = new Map<string, string[]>();
  for (const { league, team } of teams) {
    byLeague.set(league, [...(byLeague.get(league) ?? []), team]);
  }
  return [...byLeague]
    .map(([league, names]) => `- ${league}: ${names.join(', ')}`)
    .join('\n');
}
