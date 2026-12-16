import {
  creditsMessage,
  fetchParlayLinesResult,
  parlayLinesFailureMessage,
} from './parlay-lines.server';
import type { SideGameOpener, SideGameOpenOutcome } from './types';
import { automationLeavesWeekAlone, sideGameWeekIsDue } from './weeks';
import { DateTime } from 'luxon';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { PLAYOFF_GAMES, parlayAutomationCovers } from '~/libs/parlay/launch';
import { getWeekNflGames } from '~/models/nflgame.server';
import type { ParlayWeek } from '~/models/parlayweek.server';
import {
  createClosedParlayWeek,
  getParlayWeekByYearAndWeek,
  markParlayWeekBracketAlerted,
  markParlayWeekOpenAlerted,
  openParlayWeekWithLines,
  recordParlayOpenAttempt,
  writeParlayWeekLines,
} from '~/models/parlayweek.server';

/**
 * How many runs may ask the Odds API to open one week: the first, then up to
 * three retries, one per six-hour run.
 */
const MAX_OPEN_ATTEMPTS = 4;

/**
 * The Parlay Challenge half of the opening phase, for the weeks
 * `parlayAutomationCovers`: weeks 1 to 17 and the playoffs, from the 2026
 * Wild Card round on.
 *
 * It opens at 8am Eastern on the Tuesday before the week's first kickoff, like
 * the Spread Pool, once DraftKings has game lines on every game still to play.
 * Props can trail; a game without them is offered with its game lines. A
 * playoff round waits, with no odds call, until Sleeper has every one of its
 * games, so a half-set bracket never opens half a board.
 *
 * At most `MAX_OPEN_ATTEMPTS` Odds API attempts per week: the full board costs
 * a couple of hundred credits, and a fault that repeated every run would spend
 * them all. The first attempt saves what it got as a closed, automation-owned
 * week; each retry asks only for the games and props still missing. The
 * attempt is counted before the call, so a run that dies mid-call still uses
 * it up. Once the last attempt fails, one admin alert is posted and the week is
 * the admin's to finish with Update Lines and Open Week. A later run only
 * re-posts that alert if Discord was down, with no odds call. A week an admin
 * owns is left completely alone. Once open, the board is only refreshed by an
 * admin.
 */
export const parlayChallengeOpener: SideGameOpener = {
  game: 'Parlay Challenge',
  async openWeek(year, week, firstGameStart, now) {
    // Before launch, and outside the automated weeks: no odds call, no row.
    if (!parlayAutomationCovers(year, week)) return { status: 'skipped' };
    if (!sideGameWeekIsDue(week, firstGameStart, now, true)) {
      return { status: 'skipped' };
    }

    const existing = await getParlayWeekByYearAndWeek(year, week);
    if (automationLeavesWeekAlone(existing)) return { status: 'skipped' };
    if (existing && existing.openAttempts >= MAX_OPEN_ATTEMPTS) {
      return failOpen(
        existing,
        'The last automatic attempt did not finish.',
        week,
      );
    }

    const nflGames = await getWeekNflGames(year, week);
    if (nflGames.length === 0) return { status: 'skipped' };
    const roundGames = PLAYOFF_GAMES[week];
    if (roundGames !== undefined && nflGames.length < roundGames) {
      return { status: 'skipped' };
    }

    // The week is written, and the attempt counted, before the odds call.
    const parlayWeek = await recordParlayOpenAttempt(
      existing ?? (await createClosedParlayWeek(year, week)),
    );

    const odds = await fetchParlayLinesResult(year, week, nflGames, {
      now,
      parlayWeek,
      onlyMissing: true,
    });
    if (!odds.ok) {
      return retryOrFail(
        parlayWeek,
        parlayLinesFailureMessage(odds.reason),
        week,
      );
    }

    const credits = creditsMessage(odds.usage);
    if (odds.gamesWithoutLines > 0) {
      await writeParlayWeekLines(parlayWeek, odds.lines, odds.scope);
      return retryOrFail(
        parlayWeek,
        `${missingLineReason(odds.gamesWithoutLines)} (${credits})`,
        week,
      );
    }

    await openParlayWeekWithLines(parlayWeek, odds.lines, odds.scope);

    const outcome: SideGameOpenOutcome = {
      status: 'opened',
      detail: `${nflGames.length} games are on the board (${credits})`,
    };
    if (odds.propFailures > 0) {
      // In the opened alert as well as the run report, so the admin who reads
      // the alert knows the board is short.
      const missing = `Props failed to load for ${odds.propFailures} ${
        odds.propFailures === 1 ? 'game' : 'games'
      }: press Update Lines on the admin page to add them.`;
      outcome.detail += `. ${missing}`;
      outcome.warning = `Parlay Challenge week ${week}: ${missing}`;
    }
    return outcome;
  },
};

/**
 * A failed attempt: the next run tries again while attempts remain, and the
 * last one posts the alert.
 */
async function retryOrFail(
  parlayWeek: ParlayWeek,
  reason: string,
  week: number,
): Promise<SideGameOpenOutcome> {
  if (parlayWeek.openAttempts < MAX_OPEN_ATTEMPTS) {
    return {
      status: 'skipped',
      warning: `Parlay Challenge week ${week}: attempt ${parlayWeek.openAttempts} of ${MAX_OPEN_ATTEMPTS} to open failed: ${reason} The next run tries again.`,
    };
  }
  return failOpen(parlayWeek, reason, week);
}

/**
 * Posts the one failure alert and records it. The alert comes after the
 * week's write, and a failed post only becomes a warning: the marker is set
 * only when the alert was posted, so a Discord outage, or a run with posting
 * off, leaves it unset and the next run posts the alert again, without another
 * odds call.
 */
async function failOpen(
  parlayWeek: ParlayWeek,
  reason: string,
  week: number,
): Promise<SideGameOpenOutcome> {
  if (parlayWeek.openAlertedAt) return { status: 'skipped' };

  return postOnce(
    `**Parlay Challenge** week ${week} failed to open after ${MAX_OPEN_ATTEMPTS} automatic attempts: ${reason} It will not try again: press Update Lines, then Open Week, on the admin page.`,
    week,
    () => markParlayWeekOpenAlerted(parlayWeek),
  );
}

/**
 * Wednesday 8am Eastern after a playoff round's last kickoff: by then Sleeper
 * should list every game of the next round.
 */
export function playoffBracketDueAt(lastKickoff: Date): Date {
  const kickoff = DateTime.fromJSDate(lastKickoff).setZone('America/New_York');
  const days = (3 - kickoff.weekday + 7) % 7 || 7;
  return kickoff
    .plus({ days })
    .set({ hour: 8, minute: 0, second: 0, millisecond: 0 })
    .toJSDate();
}

/**
 * One admin alert when Sleeper still lacks part of a playoff round by the
 * Wednesday morning after the round before it: the board waits for the full
 * round, so without the alert it would wait in silence. No odds call is made
 * and no attempt is used: the week row it writes, as the alert's marker, has
 * `openAttempts` 0, so the opener still gets its full attempts once the round
 * is in.
 */
export async function alertIncompleteBracket(
  year: number,
  week: number,
  storedGames: number,
  now: Date,
): Promise<SideGameOpenOutcome> {
  const roundGames = PLAYOFF_GAMES[week];
  if (roundGames === undefined || storedGames >= roundGames) {
    return { status: 'skipped' };
  }
  if (!parlayAutomationCovers(year, week)) return { status: 'skipped' };

  const previous = await getWeekNflGames(year, week - 1);
  if (previous.length === 0) return { status: 'skipped' };
  const lastKickoff = previous.reduce(
    (last, game) => (game.gameStartTime > last ? game.gameStartTime : last),
    previous[0].gameStartTime,
  );
  if (now < playoffBracketDueAt(lastKickoff)) return { status: 'skipped' };

  const existing = await getParlayWeekByYearAndWeek(year, week);
  if (automationLeavesWeekAlone(existing) || existing?.bracketAlertedAt) {
    return { status: 'skipped' };
  }

  return postOnce(
    `**Parlay Challenge** week ${week} is waiting on Sleeper: it lists ${storedGames} of the round's ${roundGames} games, and the board opens only once it has all of them. Check the schedule, or press Resync NFL Games, then Update Lines and Open Week, on the admin page.`,
    week,
    async () =>
      markParlayWeekBracketAlerted(
        existing ?? (await createClosedParlayWeek(year, week)),
      ),
  );
}

/**
 * Posts an admin alert and, only when it went out, runs `mark`. A failed post
 * becomes a warning, and posting off leaves the marker unset, so a later run
 * posts it again.
 */
async function postOnce(
  message: string,
  week: number,
  mark: () => Promise<unknown>,
): Promise<SideGameOpenOutcome> {
  let posted = false;
  let warning: string | undefined;
  try {
    const result = await postAdminAlert(message);
    if (result.status === 'skipped') console.warn(result.reason);
    // Posting off, or no channel set: leave the marker unset so the alert
    // goes out once posting is back on.
    posted = result.status === 'posted';
  } catch (error) {
    warning = `Admin alert failed for Parlay Challenge week ${week}: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  if (posted) await mark();
  return warning ? { status: 'skipped', warning } : { status: 'skipped' };
}

function missingLineReason(count: number) {
  return `${count} ${count === 1 ? 'game has' : 'games have'} no lines.`;
}
