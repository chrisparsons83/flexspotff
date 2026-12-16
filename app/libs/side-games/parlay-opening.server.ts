import {
  creditsMessage,
  fetchParlayLinesResult,
  parlayLinesFailureMessage,
} from './parlay-lines.server';
import type { SideGameOpener, SideGameOpenOutcome } from './types';
import { automationLeavesWeekAlone, sideGameWeekIsDue } from './weeks';
import { postAdminAlert } from '~/libs/admin-alerts.server';
import { FIRST_AUTOMATED_PARLAY_SEASON } from '~/libs/parlay/launch';
import { getWeekNflGames } from '~/models/nflgame.server';
import type { ParlayWeek } from '~/models/parlayweek.server';
import {
  createAndOpenParlayWeek,
  createClosedParlayWeekWithLines,
  getParlayWeekByYearAndWeek,
  markParlayWeekOpenAlerted,
  openParlayWeekWithLines,
  writeParlayWeekLines,
} from '~/models/parlayweek.server';

/**
 * The Parlay Challenge half of the opening phase, from
 * FIRST_AUTOMATED_PARLAY_SEASON on.
 *
 * It opens at 8am Eastern on the Tuesday before the week's first kickoff, like
 * the Spread Pool, once DraftKings has game lines on every game still to play.
 * Props can trail; a game without them is offered with its game lines. Until
 * then it writes what it has into a closed, automation-owned week and retries
 * on the next run, so an admin can see the partial board and finish it.
 *
 * A retry asks only for props the week does not have yet. The full board costs
 * a couple of hundred Odds API credits; a retry costs a few. The first failed
 * attempt posts one admin alert and records `openAlertedAt`; later retries stay
 * quiet. A week an admin owns is left completely alone: no odds call, no
 * writes. Once open, the board is only refreshed by an admin.
 */
export const parlayChallengeOpener: SideGameOpener = {
  game: 'Parlay Challenge',
  async openWeek(year, week, firstGameStart, now) {
    // Before launch: no odds call, no week row, no alert.
    if (year < FIRST_AUTOMATED_PARLAY_SEASON) return { status: 'skipped' };
    if (!sideGameWeekIsDue(week, firstGameStart, now)) {
      return { status: 'skipped' };
    }

    const existing = await getParlayWeekByYearAndWeek(year, week);
    if (automationLeavesWeekAlone(existing)) return { status: 'skipped' };

    const nflGames = await getWeekNflGames(year, week);
    if (nflGames.length === 0) return { status: 'skipped' };

    const odds = await fetchParlayLinesResult(year, week, nflGames, {
      now,
      parlayWeek: existing,
      onlyMissing: true,
    });
    if (!odds.ok) {
      // The marker lives on the week, so a due week needs a row even when the
      // odds call failed; it is also the partial week an admin can finish.
      const parlayWeek =
        existing ?? (await createClosedParlayWeekWithLines(year, week, []));

      return failOpen(parlayWeek, parlayLinesFailureMessage(odds.reason), week);
    }

    const credits = creditsMessage(odds.usage);
    if (odds.gamesWithoutLines > 0) {
      // The alert marker is read from the week as it was before this write.
      let parlayWeek = existing;
      if (parlayWeek) {
        await writeParlayWeekLines(parlayWeek, odds.lines, odds.scope);
      } else {
        parlayWeek = await createClosedParlayWeekWithLines(
          year,
          week,
          odds.lines,
        );
      }

      return failOpen(
        parlayWeek,
        `${missingLineReason(odds.gamesWithoutLines)} (${credits})`,
        week,
      );
    }

    if (existing) {
      await openParlayWeekWithLines(existing, odds.lines, odds.scope);
    } else {
      await createAndOpenParlayWeek(year, week, odds.lines);
    }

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
 * Posts the one first-failure alert and records it. The alert comes after the
 * week's write, and a failed post only becomes a warning: the marker is set
 * only when the post returned, so a Discord outage leaves it unset and the next
 * run retries the alert.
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
      `**Parlay Challenge** week ${week} failed to open: ${reason}`,
    );
    if (result.status === 'skipped') console.warn(result.reason);
    posted = true;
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
