import type {
  Breakdown,
  OverallRow,
  StandingsRow,
  SurvivorFigures,
  Tone,
  WeeklyFigures,
  WriteupFigures,
} from './figures';
import { countingRows } from './figures';
import type { WriteupGame } from './games';
import {
  isPoolRunning,
  survivorNotReady,
  survivorPoolFigures,
} from './survivor';
import type { DFSSurvivorUserEntry } from '@prisma/client';
import { prisma } from '~/db.server';
import type { DfsSurvivorSlot } from '~/libs/dfs-survivor/slots';
import { DFS_SURVIVOR_SLOTS, formatSlotName } from '~/libs/dfs-survivor/slots';
import type { WeeklyGame } from '~/libs/games/last-week.server';
import { getWeekResults } from '~/libs/games/last-week.server';
import { getDfsSurvivorWeeksWithEntries } from '~/models/dfssurvivorweek.server';
import { getLocksGamesByYearAndWeek } from '~/models/locksgame.server';
import { getLocksGamesPicksByLocksWeek } from '~/models/locksgamepicks.server';
import { getLocksWeekByYearAndWeek } from '~/models/locksweek.server';
import { getWeekNflGames } from '~/models/nflgame.server';
import { getPoolGamesPicksByPoolWeek } from '~/models/poolgamepicks.server';
import { getPoolWeekByYearAndWeek } from '~/models/poolweek.server';
import {
  dfsSurvivorSeasonTotals,
  locksSeasonTotals,
  qbStreamingSeasonTotals,
  spreadPoolSeasonTotals,
} from '~/models/profile/sideGameSeasons.server';
import { STARTING_BANK } from '~/models/profile/spreadPoolProfile';
import { getQBSelectionsByWeek } from '~/models/qbselection.server';
import { getQBStreamingWeekByYearAndWeek } from '~/models/qbstreamingweek.server';
import { getSurvivorPoolsByYear } from '~/models/survivor.server';
import { getUsersByIds } from '~/models/user.server';
import type { WriteupKey } from '~/models/writeup.server';
import { getLocksWeekCutoff, isLocksWeekLocked } from '~/utils/locks';
import { assignCompetitionRanks } from '~/utils/rank';

type WeeklyWriteupGame = Exclude<WriteupGame, 'SURVIVOR'>;

/**
 * Everyone's picks for the week, in the shape each game's own standings rows
 * take them. Only picks already public on those pages are in here: an admin
 * plays too, and must not see the rest early.
 */
export type WeekPicks =
  | {
      game: 'QB_STREAMING';
      picks: {
        userId: string;
        standardPlayer: QBSide;
        deepPlayer: QBSide;
      }[];
    }
  | {
      game: 'SPREAD_POOL';
      picks: Awaited<ReturnType<typeof getPoolGamesPicksByPoolWeek>>;
    }
  | {
      game: 'LOCKS';
      picks: Awaited<ReturnType<typeof getLocksGamesPicksByLocksWeek>>;
    }
  | {
      game: 'DFS_SURVIVOR';
      picks: (DFSSurvivorUserEntry & {
        player: { fullName: string; position: string };
      })[];
    };

type QBSide = {
  nflGame: { gameStartTime: Date };
  player: { fullName: string };
  pointsScored: number;
};

type WeekData = {
  scored: boolean;
  picks: WeekPicks;
  breakdown: Breakdown;
};

/** How a picked team did, in the game's own words. */
function teamOutcome(
  pick: { isScored: boolean | null; isWin: number; isLoss: number },
  words: { win: string; loss: string; push: string },
): { result: string; tone: Tone } {
  if (!pick.isScored) return { result: 'Pending', tone: null };
  if (pick.isWin === 1) return { result: words.win, tone: 'positive' };
  if (pick.isLoss === 1) return { result: words.loss, tone: 'negative' };
  return { result: words.push, tone: null };
}

async function qbStreamingWeek(
  year: number,
  weekNumber: number,
): Promise<WeekData | null> {
  const week = await getQBStreamingWeekByYearAndWeek(year, weekNumber);
  if (!week) return null;
  const selections = await getQBSelectionsByWeek(week.id);
  const now = new Date();

  const list = (title: string, side: 'standardPlayer' | 'deepPlayer') => {
    const rows = new Map<
      string,
      { key: string; name: string; points: number; pickers: number }
    >();
    for (const selection of selections) {
      const option = selection[side];
      if (option.nflGame.gameStartTime >= now) continue;
      const row = rows.get(option.id) ?? {
        key: option.id,
        name: option.player.fullName,
        points: option.pointsScored,
        pickers: 0,
      };
      row.pickers += 1;
      rows.set(option.id, row);
    }
    return {
      title,
      rows: [...rows.values()].sort(
        (a, b) => b.points - a.points || a.name.localeCompare(b.name),
      ),
    };
  };
  // The row says "Pending" for a pick whose game has not started, and only
  // what it needs is sent, so the page's data does not give the pick away.
  const side = (option: (typeof selections)[number]['standardPlayer']) => ({
    nflGame: { gameStartTime: option.nflGame.gameStartTime },
    player: {
      fullName:
        option.nflGame.gameStartTime < now ? option.player.fullName : '',
    },
    pointsScored: option.pointsScored,
  });

  return {
    scored: week.isScored,
    picks: {
      game: 'QB_STREAMING',
      picks: selections.map(selection => ({
        userId: selection.userId,
        standardPlayer: side(selection.standardPlayer),
        deepPlayer: side(selection.deepPlayer),
      })),
    },
    breakdown: {
      kind: 'quarterbacks',
      lists: [list('Standard', 'standardPlayer'), list('Deep', 'deepPlayer')],
    },
  };
}

async function spreadPoolWeek(
  year: number,
  weekNumber: number,
): Promise<WeekData | null> {
  const week = await getPoolWeekByYearAndWeek(year, weekNumber);
  if (!week) return null;
  const now = new Date();
  const picks = (await getPoolGamesPicksByPoolWeek(week)).filter(
    pick => pick.amountBet > 0 && pick.poolGame.game.gameStartTime < now,
  );

  const rows = new Map<
    string,
    Extract<Breakdown, { kind: 'bets' }>['rows'][number]
  >();
  for (const pick of picks) {
    const spread =
      pick.teamBetId === pick.poolGame.game.homeTeamId
        ? pick.poolGame.homeSpread
        : -pick.poolGame.homeSpread;
    const row = rows.get(pick.teamBetId) ?? {
      key: pick.teamBetId,
      team: `${pick.teamBet.mascot} ${
        spread === 0 ? 'even' : spread > 0 ? `+${spread}` : spread
      }`,
      amount: 0,
      bettors: 0,
      ...teamOutcome(pick, { win: 'Covered', loss: 'Lost', push: 'Pushed' }),
    };
    row.amount += pick.amountBet;
    row.bettors += 1;
    rows.set(pick.teamBetId, row);
  }

  return {
    scored: week.isWeekScored,
    picks: { game: 'SPREAD_POOL', picks },
    breakdown: {
      kind: 'bets',
      rows: [...rows.values()].sort(
        (a, b) => b.amount - a.amount || a.team.localeCompare(b.team),
      ),
    },
  };
}

async function locksWeek(
  year: number,
  weekNumber: number,
): Promise<WeekData | null> {
  const week = await getLocksWeekByYearAndWeek(year, weekNumber);
  if (!week) return null;
  const now = new Date();
  // A pick is public once its game has kicked off or the whole week has
  // locked, as on the week's standings page.
  const weekLocked = isLocksWeekLocked(
    getLocksWeekCutoff(
      (await getLocksGamesByYearAndWeek(year, weekNumber)).map(
        ({ game }) => game,
      ),
    ),
    now,
  );
  const picks = (await getLocksGamesPicksByLocksWeek(week)).filter(
    pick =>
      pick.isActive !== 0 &&
      (weekLocked || pick.locksGame.game.gameStartTime < now),
  );

  const rows = new Map<
    string,
    Extract<Breakdown, { kind: 'teams' }>['rows'][number]
  >();
  for (const pick of picks) {
    const row = rows.get(pick.teamBetId) ?? {
      key: pick.teamBetId,
      team: pick.teamBet.mascot,
      pickers: 0,
      ...teamOutcome(pick, { win: 'Won', loss: 'Lost', push: 'Tied' }),
    };
    row.pickers += 1;
    rows.set(pick.teamBetId, row);
  }

  return {
    scored: week.isWeekScored,
    picks: { game: 'LOCKS', picks },
    breakdown: {
      kind: 'teams',
      rows: [...rows.values()].sort(
        (a, b) => b.pickers - a.pickers || a.team.localeCompare(b.team),
      ),
    },
  };
}

async function dfsSurvivorWeek(
  year: number,
  week: number,
): Promise<WeekData | null> {
  const [userWeeks, games] = await Promise.all([
    getDfsSurvivorWeeksWithEntries(year, week),
    getWeekNflGames(year, week),
  ]);
  if (userWeeks.length === 0) return null;
  const now = new Date();
  const notStarted = new Set(
    games.filter(game => game.gameStartTime >= now).map(game => game.id),
  );

  return {
    scored: userWeeks.some(userWeek => userWeek.isScored),
    picks: {
      game: 'DFS_SURVIVOR',
      picks: userWeeks.flatMap(userWeek =>
        userWeek.entries
          .filter(entry => !notStarted.has(entry.nflGameId))
          .map(entry => ({
            ...entry,
            player: {
              fullName: entry.player.fullName,
              position: entry.player.position ?? '',
            },
          })),
      ),
    },
    // Filled in from the winners, once the week's results are ranked.
    breakdown: { kind: 'lineups', lineups: [] },
  };
}

/** The winning lineups, in lineup order. More than one when first is tied. */
function winningLineups(results: StandingsRow[], picks: WeekPicks): Breakdown {
  const entries = picks.game === 'DFS_SURVIVOR' ? picks.picks : [];
  const slotOrder = (slot: string) =>
    DFS_SURVIVOR_SLOTS.indexOf(slot as DfsSurvivorSlot);
  return {
    kind: 'lineups',
    lineups: results
      .filter(row => row.rank === 1)
      .map(row => ({
        member: { discordId: row.discordId, name: row.name },
        label: row.label,
        players: entries
          .filter(entry => entry.userId === row.userId)
          .sort((a, b) => slotOrder(a.position) - slotOrder(b.position))
          .map(entry => ({
            slot: formatSlotName(entry.position as DfsSurvivorSlot),
            name: entry.player.fullName,
            points: entry.points,
          })),
      }))
      .filter(lineup => lineup.players.length > 0),
  };
}

const GAMES: Record<
  WeeklyWriteupGame,
  {
    weekly: WeeklyGame;
    load: (year: number, week: number) => Promise<WeekData | null>;
    totals: typeof locksSeasonTotals;
    totalLabel: (total: number) => string;
  }
> = {
  QB_STREAMING: {
    weekly: 'qbStreaming',
    load: qbStreamingWeek,
    totals: qbStreamingSeasonTotals,
    totalLabel: total => total.toFixed(2),
  },
  SPREAD_POOL: {
    weekly: 'spreadPool',
    load: spreadPoolWeek,
    totals: spreadPoolSeasonTotals,
    totalLabel: net => `${STARTING_BANK + net}`,
  },
  LOCKS: {
    weekly: 'locks',
    load: locksWeek,
    totals: locksSeasonTotals,
    totalLabel: total => `${total}`,
  },
  DFS_SURVIVOR: {
    weekly: 'dfsSurvivor',
    load: dfsSurvivorWeek,
    totals: dfsSurvivorSeasonTotals,
    totalLabel: total => total.toFixed(2),
  },
};

/** Season totals through a week, ranked best first. */
async function rankedTotals(
  game: WeeklyWriteupGame,
  year: number,
  throughWeek: number,
) {
  let totals = [
    ...((await GAMES[game].totals([year], { throughWeek })).get(year) ?? []),
  ];
  if (game === 'SPREAD_POOL') {
    // The standings page only lists members who have had a bet scored, so one
    // who has done nothing but miss weeks is not ranked.
    const bettors = await prisma.poolGamePick.findMany({
      where: {
        isScored: true,
        amountBet: { gt: 0 },
        poolGame: { poolWeek: { year, weekNumber: { lte: throughWeek } } },
      },
      distinct: ['userId'],
      select: { userId: true },
    });
    const userIds = new Set(bettors.map(bettor => bettor.userId));
    totals = totals.filter(([userId]) => userIds.has(userId));
  }
  return assignCompetitionRanks(
    totals
      .map(([userId, score]) => ({ userId, score }))
      .sort((a, b) => b.score - a.score),
    row => row.score,
  );
}

/** Ties read alphabetically, so a refreshed embed keeps its order. */
const byRankThenName = (a: StandingsRow, b: StandingsRow) =>
  a.rank - b.rank || a.name.localeCompare(b.name);

async function weeklyFigures(
  game: WeeklyWriteupGame,
  year: number,
  week: number,
): Promise<{ figures: WeeklyFigures; picks: WeekPicks } | null> {
  const { weekly, load, totalLabel } = GAMES[game];
  const data = await load(year, week);
  if (!data) return null;

  const [weekRows, totals, previousTotals] = await Promise.all([
    getWeekResults(weekly, year, week),
    rankedTotals(game, year, week),
    rankedTotals(game, year, week - 1),
  ]);
  const users = new Map(
    (
      await getUsersByIds([
        ...new Set([...weekRows, ...totals].map(row => row.userId)),
      ])
    ).map(user => [user.id, user]),
  );
  const member = (userId: string) => {
    const user = users.get(userId);
    return {
      userId,
      discordId: user?.discordId ?? null,
      name: user?.discordName ?? 'Former member',
      username: user?.discordUsername ?? null,
    };
  };

  const results: StandingsRow[] = weekRows
    .map(({ userId, rank, score, label }) => ({
      ...member(userId),
      rank,
      score,
      label,
    }))
    .sort(byRankThenName);
  const previousRanks = new Map(
    previousTotals.map(row => [row.userId, row.rank]),
  );
  const overall: OverallRow[] = totals
    .map(({ userId, rank, score }) => ({
      ...member(userId),
      rank,
      score,
      label: totalLabel(score),
      previousRank: previousRanks.get(userId) ?? null,
    }))
    .sort(byRankThenName);

  const notReady = data.scored ? null : `Week ${week} has not been scored yet.`;
  return {
    figures: {
      game,
      year,
      week,
      notReady,
      results,
      overall,
      breakdown:
        game === 'DFS_SURVIVOR'
          ? winningLineups(
              countingRows({ game, notReady }, results),
              data.picks,
            )
          : data.breakdown,
    },
    picks: data.picks,
  };
}

async function survivorFigures(
  year: number,
  week: number,
): Promise<SurvivorFigures | null> {
  const [allPools, games] = await Promise.all([
    getSurvivorPoolsByYear(year),
    getWeekNflGames(year, week),
  ]);
  const pools = allPools.filter(pool => isPoolRunning(pool, week));
  if (pools.length === 0) return null;
  return {
    game: 'SURVIVOR',
    year,
    week,
    notReady: survivorNotReady(week, pools, games),
    pools: pools.map(pool => survivorPoolFigures(pool, week)),
  };
}

/**
 * A game week's figures with everyone's public picks, or null for a week the
 * game does not have: no week set up, or no Survivor pool running in it.
 */
export async function getWriteupFigures({
  game,
  year,
  week,
}: WriteupKey): Promise<{
  figures: WriteupFigures;
  picks: WeekPicks | null;
} | null> {
  if (game !== 'SURVIVOR') return weeklyFigures(game, year, week);
  const figures = await survivorFigures(year, week);
  return figures && { figures, picks: null };
}
