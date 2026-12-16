import { errorMessage } from './errors';
import { DateTime } from 'luxon';
import { syncNflGameWeek } from '~/libs/syncs.server';
import { getWeekNflGames } from '~/models/nflgame.server';
import { areAllNflGamesComplete } from '~/utils/helpers';

export const PACIFIC = 'America/Los_Angeles';

/** Why a week that should be over could not be counted. */
export type WeekProblem = {
  week: number;
  kind: 'refresh-failed' | 'unfinished';
  text: string;
};

/** The NFL weeks playoff rounds are played in, each judged once a run. */
export class PlayoffWeeks {
  readonly problems: WeekProblem[] = [];

  private finished = new Map<number, Promise<boolean>>();
  private year: number;
  private now: Date;

  constructor(year: number, now: Date) {
    this.year = year;
    this.now = now;
  }

  /** Whether the week's last game has started. */
  async allGamesKickedOff(week: number) {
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
   * Whether it is past 9pm Pacific on the first Tuesday from the week's last
   * kickoff, three hours before waivers run. Anything still open by then needs
   * an admin.
   */
  async isPastDeadline(week: number) {
    const lastKickoff = await this.lastKickoff(week);
    if (!lastKickoff) return false;

    const kickoff = DateTime.fromJSDate(lastKickoff).setZone(PACIFIC);
    const deadline = kickoff
      .plus({ days: (2 - kickoff.weekday + 7) % 7 })
      .set({ hour: 21, minute: 0, second: 0, millisecond: 0 });
    return this.now >= deadline.toJSDate();
  }

  /**
   * Whether every NFL game of the week is complete. The score sync only keeps
   * the week being played up to date, so a week whose games have all started is
   * refreshed from Sleeper before it is judged unfinished. A week with no stored
   * games is not finished.
   */
  private async checkFinished(week: number) {
    if (await this.allGamesComplete(week)) return true;
    if (!(await this.allGamesKickedOff(week))) return false;

    try {
      await syncNflGameWeek(this.year, [week]);
    } catch (error) {
      this.problems.push({
        week,
        kind: 'refresh-failed',
        text: `NFL week ${week} could not be refreshed: ${errorMessage(error)}`,
      });
      return false;
    }
    if (await this.allGamesComplete(week)) return true;

    // A postponed or replaced game can stay open for good, and no team is locked
    // until it is settled.
    if (await this.isPastDeadline(week)) {
      this.problems.push({
        week,
        kind: 'unfinished',
        text: `NFL week ${week} still has an unfinished game, so its eliminated teams cannot be locked before waivers run`,
      });
    }
    return false;
  }

  private async allGamesComplete(week: number) {
    return (
      (await this.lastKickoff(week)) !== null &&
      (await areAllNflGamesComplete(this.year, week))
    );
  }

  private async lastKickoff(week: number) {
    const games = await getWeekNflGames(this.year, week);
    return games.at(-1)?.gameStartTime ?? null;
  }
}
