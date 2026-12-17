import { parlayBoards } from './launch';
import {
  type ParlayPhase,
  hitLeaderboard,
  phaseOf,
  weekLabel,
} from './standings';
import { getKickedOffNflWeeks } from '~/models/nflgame.server';
import { getHitParlaysByYear, getParlayYears } from '~/models/parlay.server';
import {
  getNewestParlayWeekForYear,
  getParlayWeeksByYear,
} from '~/models/parlayweek.server';
import { LAST_REGULAR_SEASON_WEEK } from '~/utils/nfl-weeks';

/** One board's hits, longest first, with who hit them and when. */
export async function parlayLeaderboard(year: number, phase: ParlayPhase) {
  const parlays = (await getHitParlaysByYear(year)).filter(
    parlay => phaseOf(parlay.parlayWeek.weekNumber) === phase,
  );
  const byId = new Map(parlays.map(parlay => [parlay.id, parlay]));

  return hitLeaderboard(
    parlays.map(parlay => ({
      parlayId: parlay.id,
      userId: parlay.userId,
      weekNumber: parlay.parlayWeek.weekNumber,
      legs: parlay._count.legs,
      decimalOdds: parlay.decimalOdds,
    })),
  ).map(row => {
    const user = byId.get(row.parlayId)!.user;
    return {
      ...row,
      user,
      member: user.discordName,
      week: weekLabel(row.weekNumber),
    };
  });
}

/**
 * The board a season shows: the playoffs once every regular-season game has
 * kicked off, the regular season until then. A past season shows its playoffs,
 * and a season with one board always shows that one.
 */
export async function currentParlayPhase(
  year: number,
  now = new Date(),
): Promise<ParlayPhase> {
  const boards = parlayBoards(year);
  if (boards.length === 1) return boards[0];

  const [kickedOff, newest] = await Promise.all([
    getKickedOffNflWeeks(year, now),
    getNewestParlayWeekForYear(year),
  ]);
  if (kickedOff.has(LAST_REGULAR_SEASON_WEEK)) return 'playoffs';
  return newest ? phaseOf(newest.weekNumber) : 'regular';
}

/** Reads `?board=` from a standings address; anything else is no choice. */
export function boardParam(request: Request): ParlayPhase | undefined {
  const board = new URL(request.url).searchParams.get('board');
  return board === 'regular' || board === 'playoffs' ? board : undefined;
}

/**
 * One season's board, the one asked for if the season has it or else the one
 * the season is in, with every week members have seen for the week picker.
 */
export async function parlayBoard(year: number, asked?: ParlayPhase) {
  const boards = parlayBoards(year);
  const phase =
    asked && boards.includes(asked) ? asked : await currentParlayPhase(year);
  const [rows, weeks, years] = await Promise.all([
    parlayLeaderboard(year, phase),
    getParlayWeeksByYear(year),
    getParlayYears(),
  ]);

  return {
    year,
    phase,
    boards,
    rows,
    years,
    weeks: weeks.filter(week => week.isOpen).map(week => week.weekNumber),
  };
}
