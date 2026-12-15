import {
  type ParlayPhase,
  hitLeaderboard,
  phaseOf,
  weekLabel,
} from './standings';
import { getHitParlaysByYear, getParlayYears } from '~/models/parlay.server';
import {
  getNewestParlayWeekForYear,
  getParlayWeeksByYear,
} from '~/models/parlayweek.server';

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

/** The board the overview shows: the playoffs once a playoff week exists. */
export async function currentParlayPhase(year: number): Promise<ParlayPhase> {
  const newest = await getNewestParlayWeekForYear(year);
  return newest ? phaseOf(newest.weekNumber) : 'regular';
}

/** One season's board for the regular season or the playoffs. */
export async function parlayBoard(year: number, phase: ParlayPhase) {
  const [rows, weeks, years] = await Promise.all([
    parlayLeaderboard(year, phase),
    getParlayWeeksByYear(year),
    getParlayYears(),
  ]);

  return {
    year,
    phase,
    rows,
    years,
    // Only weeks members have seen, and only this board's.
    weeks: weeks
      .filter(week => week.isOpen && phaseOf(week.weekNumber) === phase)
      .map(week => week.weekNumber),
  };
}
