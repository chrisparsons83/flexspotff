import {
  creditsMessage,
  fetchParlayLinesResult,
  parlayLinesFailureMessage,
} from './parlay-lines.server';
import type { SideGameOpener, SideGameOpenOutcome } from './types';
import { automationLeavesWeekAlone, sideGameWeekIsDue } from './weeks';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { PLAYOFF_GAMES, parlayAutomationCovers } from '~/libs/parlay/launch';
import { getWeekNflGames } from '~/models/nflgame.server';
import type { ParlayWeek } from '~/models/parlayweek.server';
import {
  createAndOpenParlayWeek,
  createClosedParlayWeekWithLines,
  getParlayWeekByYearAndWeek,
  markParlayWeekOpenAlerted,
} from '~/models/parlayweek.server';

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
 * One Odds API attempt per week, ever: the full board costs a couple of
 * hundred credits, and a fault that repeated every run would spend them all.
 * An attempt that fails, or finds a game without lines, saves what it got as a
 * closed, automation-owned week and posts one admin alert; from then on the
 * week is the admin's to finish with Update Lines and Open Week. A later run
 * only re-posts that alert if Discord was down, with no odds call. A week an
 * admin owns is left completely alone. Once open, the board is only refreshed
 * by an admin.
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
    // A closed week the automation owns is the mark of its one attempt.
    if (existing) {
      return failOpen(existing, 'The automatic attempt did not finish.', week);
    }

    const nflGames = await getWeekNflGames(year, week);
    if (nflGames.length === 0) return { status: 'skipped' };
    const roundGames = PLAYOFF_GAMES[week];
    if (roundGames !== undefined && nflGames.length < roundGames) {
      return { status: 'skipped' };
    }

    const odds = await fetchParlayLinesResult(year, week, nflGames, {
      now,
      parlayWeek: null,
      onlyMissing: true,
    });
    if (!odds.ok) {
      // The week is the marker that the attempt was made, and the board an
      // admin finishes, so it is written even when the odds call failed.
      const parlayWeek = await createClosedParlayWeekWithLines(year, week, []);
      return failOpen(parlayWeek, parlayLinesFailureMessage(odds.reason), week);
    }

    const credits = creditsMessage(odds.usage);
    if (odds.gamesWithoutLines > 0) {
      const parlayWeek = await createClosedParlayWeekWithLines(
        year,
        week,
        odds.lines,
      );
      return failOpen(
        parlayWeek,
        `${missingLineReason(odds.gamesWithoutLines)} (${credits})`,
        week,
      );
    }

    await createAndOpenParlayWeek(year, week, odds.lines);

    const outcome: SideGameOpenOutcome = {
      status: 'opened',
      detail: `${nflGames.length} games are on the board (${credits})`,
    };
    if (odds.propFailures > 0) {
      outcome.warning = `Parlay Challenge week ${week}: props failed to load for ${
        odds.propFailures
      } ${
        odds.propFailures === 1 ? 'game' : 'games'
      }; an admin can refresh the board.`;
    }
    return outcome;
  },
};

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

  let posted = false;
  let warning: string | undefined;
  try {
    const result = await postAdminAlert(
      `**Parlay Challenge** week ${week} failed to open: ${reason} It will not try again: press Update Lines, then Open Week, on the admin page.`,
    );
    if (result.status === 'skipped') console.warn(result.reason);
    // Posting off, or no channel set: leave the marker unset so the alert
    // goes out once posting is back on.
    posted = result.status === 'posted';
  } catch (error) {
    warning = `Admin alert failed for Parlay Challenge week ${week}: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }

  if (posted) await markParlayWeekOpenAlerted(parlayWeek);
  return warning ? { status: 'skipped', warning } : { status: 'skipped' };
}

function missingLineReason(count: number) {
  return `${count} ${count === 1 ? 'game has' : 'games have'} no lines.`;
}
