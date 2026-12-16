import {
  ELIMINATION_ROUNDS,
  FINAL_ROUND,
  hasUndecidedGame,
  readPathResults,
  type LeagueBrackets,
  type PathResult,
} from './eliminations';
import { ClientError } from 'graphql-request';
import { DateTime } from 'luxon';
import { ZodError } from 'zod';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { getLeagueBracket, getRosterSettings } from '~/libs/sleeper/api.server';
import {
  lockRoster,
  REPLACE_TOKEN_STEPS,
  SleeperCommissionerError,
  sleeperWritesOffReason,
} from '~/libs/sleeper/commissioner.server';
import { syncNflGameWeek } from '~/libs/syncs.server';
import type { GetLeaguesByYearElement } from '~/models/league.server';
import { getLeaguesByYear } from '~/models/league.server';
import { getWeekNflGames } from '~/models/nflgame.server';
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

const PACIFIC = 'America/Los_Angeles';

type League = GetLeaguesByYearElement;

/** A problem worth an alert, keyed so the same one is not posted every run. */
type Failure = RosterLockAlertKey & { text: string; unauthorized: boolean };

type LeagueTeam = { league: string; team: string };

/** What one run found, gathered across leagues so each alert posts once. */
type Findings = {
  locked: LeagueTeam[];
  alreadyLocked: number;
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
 * Sleeper's bracket decides who is out, and a round only counts once every NFL
 * game of its week is complete. Each lock is recorded, and a recorded team is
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
    locked: [],
    alreadyLocked: 0,
    backInContention: [],
    undecided: [],
    failures: [],
  };
  const weeks = new PlayoffWeeks(season.year, now, findings.failures);

  let leaguesChecked = 0;
  for (const league of await getLeaguesByYear(season.year)) {
    const firstWeek = isUsablePlayoffWeekStart(league.playoffWeekStart)
      ? league.playoffWeekStart
      : historicalPlayoffWeekStart(league.year);
    const weekOf = (round: number) => firstWeek + round - 1;

    if (await weeks.hasKickedOff(weekOf(FINAL_ROUND))) continue;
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
      week,
      undecidedIsLate: now >= (await weeks.undecidedDeadline(week)),
      findings,
    });
  }

  const warnings = await postAlerts(findings);
  const errors = findings.failures.map(failure => failure.text);

  if (leaguesChecked === 0 && errors.length === 0) {
    return nothing('No playoff round to lock rosters for');
  }
  const message = [
    `${findings.locked.length} locked`,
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

/** The NFL weeks playoff rounds are played in, each looked up once a run. */
class PlayoffWeeks {
  private finished = new Map<number, Promise<boolean>>();
  private year: number;
  private now: Date;
  private failures: Failure[];

  constructor(year: number, now: Date, failures: Failure[]) {
    this.year = year;
    this.now = now;
    this.failures = failures;
  }

  /** The finals' last game has started, so there is nobody left to lock. */
  async hasKickedOff(week: number) {
    const lastKickoff = await this.lastKickoff(week);
    return lastKickoff !== null && lastKickoff <= this.now;
  }

  isFinished(week: number) {
    let finished = this.finished.get(week);
    if (!finished) {
      finished = this.checkFinished(week);
      this.finished.set(week, finished);
    }
    return finished;
  }

  /**
   * 9pm Pacific on the first Tuesday from the week's last kickoff, three hours
   * before waivers run.
   */
  async undecidedDeadline(week: number): Promise<Date> {
    const kickoff = DateTime.fromJSDate(
      (await this.lastKickoff(week)) ?? this.now,
    ).setZone(PACIFIC);
    return kickoff
      .plus({ days: (2 - kickoff.weekday + 7) % 7 })
      .set({ hour: 21, minute: 0, second: 0, millisecond: 0 })
      .toJSDate();
  }

  /**
   * Whether every NFL game of the week is complete. The score sync only keeps
   * the week being played up to date, so a week whose games have all started is
   * refreshed from Sleeper before it is judged unfinished. A week with no stored
   * games is not finished.
   */
  private async checkFinished(week: number) {
    if (await this.allGamesComplete(week)) return true;
    if (!(await this.hasKickedOff(week))) return false;

    try {
      await syncNflGameWeek(this.year, [week]);
    } catch (error) {
      this.failures.push({
        year: this.year,
        week,
        key: 'nfl-games',
        text: `NFL week ${week} could not be refreshed: ${describeError(
          error,
        )}`,
        unauthorized: false,
      });
      return false;
    }
    return this.allGamesComplete(week);
  }

  private async allGamesComplete(week: number) {
    const games = await getWeekNflGames(this.year, week);
    return games.length > 0 && games.every(game => game.status === 'complete');
  }

  private async lastKickoff(week: number) {
    const games = await getWeekNflGames(this.year, week);
    return games.at(-1)?.gameStartTime ?? null;
  }
}

async function checkLeague({
  league,
  rounds,
  week,
  undecidedIsLate,
  findings,
}: {
  league: League;
  rounds: number[];
  /** The NFL week of the latest finished round. */
  week: number;
  undecidedIsLate: boolean;
  findings: Findings;
}) {
  const { year } = league;
  const fail = (subject: string, name: string, error: unknown) => {
    const kind =
      error instanceof SleeperCommissionerError ? error.kind : 'error';
    const unauthorized = kind === 'unauthorized';
    findings.failures.push({
      year,
      week,
      // A rejected token fails every team the same way, so it is one failure.
      key: unauthorized ? 'token' : `${subject}:${kind}`,
      text: `${name}: ${describeError(error)}`,
      unauthorized,
    });
  };

  try {
    const [winners, losers] = await Promise.all([
      getLeagueBracket(league.sleeperLeagueId, 'winners_bracket'),
      getLeagueBracket(league.sleeperLeagueId, 'losers_bracket'),
    ]);
    const brackets: LeagueBrackets = { WINNERS: winners, LOSERS: losers };
    const { eliminated, advanced } = readPathResults(brackets, rounds);
    const locks = await getRosterLocks(league.id);

    if (undecidedIsLate && hasUndecidedGame(brackets, Math.max(...rounds))) {
      findings.undecided.push({
        year,
        week,
        key: `undecided:${league.id}`,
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

    const recorded = new Set(locks.map(lock => lock.rosterId));
    for (const team of eliminated) {
      if (recorded.has(team.rosterId)) continue;
      const name = teamName(league, team.rosterId);
      try {
        if (await lockTeam(league, team)) {
          findings.locked.push({ league: league.name, team: name });
        } else {
          findings.alreadyLocked++;
        }
      } catch (error) {
        fail(
          `team:${league.id}:${team.rosterId}`,
          `${league.name}, ${name}`,
          error,
        );
      }
    }
  } catch (error) {
    fail(`league:${league.id}`, league.name, error);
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
      warnings.push(`Admin alert failed: ${describeError(error)}`);
      return false;
    }
  };

  if (findings.locked.length > 0) {
    await post(
      `**Rosters locked** for eliminated teams:\n${listByLeague(
        findings.locked,
      )}`,
    );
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

function describeError(error: unknown) {
  if (error instanceof ZodError) return 'Sleeper sent an unexpected answer';
  // Its own message holds the whole request and response.
  if (error instanceof ClientError) {
    return `Sleeper's scores request failed (HTTP ${error.response.status})`;
  }
  return error instanceof Error ? error.message : 'Unknown error';
}
