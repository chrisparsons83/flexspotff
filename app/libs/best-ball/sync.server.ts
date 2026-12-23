import {
  chooseSyncMode,
  departedOwners,
  planBestBallSync,
  weeksToFetch,
} from './plan';
import type { BestBallSyncPlan, BestBallSyncTrigger } from './plan';
import type { BestBallLeague, PrismaPromise } from '@prisma/client';
import { prisma } from '~/db.server';
import {
  getBestBallDraftPicks,
  getGuillotineRosters,
  getLeagueDrafts,
  getLeagueInfo,
  getLeagueMatchups,
  getLeagueUsers,
  getSleeperUser,
} from '~/libs/sleeper/api.server';
import { parseSleeperLeagueIdFromUrl } from '~/libs/sleeper/league-url';
import { getOwnerToUserIdMap } from '~/libs/sleeper/owners.server';
import { getPlayersBySleepersIds } from '~/models/players.server';

export type BestBallSyncResult = {
  warnings: string[];
  unmatchedTeams: number;
};

/**
 * Adds the year's best ball league from its Sleeper URL and backfills it. The
 * year and name come from Sleeper, and the season is created with it. A season
 * holds one league, so a second league for a year is refused.
 */
export async function addBestBallLeague(sleeperUrl: string) {
  const sleeperLeagueId = parseSleeperLeagueIdFromUrl(sleeperUrl);

  const existing = await prisma.bestBallLeague.findUnique({
    where: { sleeperLeagueId },
  });
  if (existing) {
    throw new Error(`"${existing.name}" has already been added.`);
  }

  const info = await getLeagueInfo(sleeperLeagueId);
  const year = Number(info.season);
  if (!Number.isInteger(year)) {
    throw new Error(`Sleeper did not say which season "${info.name}" is.`);
  }

  const taken = await prisma.bestBallLeague.findFirst({
    where: { season: { year } },
  });
  if (taken) {
    throw new Error(
      `${year} already has "${taken.name}". Delete it first to replace it.`,
    );
  }

  const season = await prisma.bestBallSeason.upsert({
    where: { year },
    update: {},
    create: { year },
  });

  const league = await prisma.bestBallLeague.create({
    data: {
      name: info.name,
      sleeperLeagueId,
      teamCount: info.total_rosters ?? 0,
      bestBallSeasonId: season.id,
    },
  });

  // The league is kept even if its first sync fails, so the admin can retry
  // from its Sync button rather than add it again.
  try {
    const result = await syncBestBallLeague(league, { trigger: 'admin' });
    return { league, year, ...result };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      league,
      year,
      warnings: [
        `The first sync failed (${message}). Press Sync to try again.`,
      ],
      unmatchedTeams: 0,
    };
  }
}

export type BestBallSyncOptions = {
  /** An admin's Sync or Resync is always a Full Sync. */
  trigger: BestBallSyncTrigger;
  ownerToUserId?: Map<string, string>;
};

/**
 * Syncs one league from Sleeper.
 *
 * A Full Sync re-reads everything Sleeper has on the league - rosters, the
 * draft, and every week's best-ball score through week 17 - and replaces what
 * is stored. It is how a league is first loaded, and it runs at every Week
 * Close, once a day, for the final, and whenever an admin asks.
 *
 * Every other run is a Live-Week Sync: rosters plus the Live Week's and the
 * week before's scores, merged into what is stored. Lineup positions come
 * from the stored draft picks and our player table. Four requests cover a Live
 * Week instead of one per week of the season.
 *
 * Each week is scored here from the whole roster's points rather than read off
 * Sleeper: its matchup `points` only sums the frozen starters, which reads far
 * too low while a week is being played. See app/libs/sleeper/best-ball.ts.
 *
 * @returns warnings for the admin, and how many teams are not matched to a
 * member yet.
 */
export async function syncBestBallLeague(
  league: BestBallLeague,
  { trigger, ownerToUserId }: BestBallSyncOptions,
): Promise<BestBallSyncResult> {
  const id = league.sleeperLeagueId;
  const [info, rosters, owners, storedTeams] = await Promise.all([
    getLeagueInfo(id),
    getGuillotineRosters(id),
    ownerToUserId ? Promise.resolve(ownerToUserId) : getOwnerToUserIdMap(),
    prisma.bestBallTeam.findMany({
      where: { bestBallLeagueId: league.id },
      select: {
        rosterId: true,
        sleeperOwnerId: true,
        sleeperDisplayName: true,
        weekScores: {
          select: {
            week: true,
            points: true,
            starters: true,
            startingPlayerPoints: true,
          },
        },
      },
    }),
  ]);

  const mode = chooseSyncMode({
    info,
    stored: {
      lastScoredWeek: league.lastScoredWeek,
      lastFullSyncAt: league.lastFullSyncAt,
    },
    trigger,
    now: new Date(),
  });
  const isFull = mode === 'full';
  const weeks = weeksToFetch(info, mode);

  // Names and the draft only change before the season or when a manager
  // leaves, so a Live-Week Sync leaves them to the next Full Sync.
  const [users, drafts] = isFull
    ? await Promise.all([getLeagueUsers(id), getLeagueDrafts(id)])
    : [[], []];

  // Take the finished draft, so a mock draft left lying around is never read.
  const draft =
    drafts.find(d => d.status === 'complete') ?? drafts[0] ?? undefined;

  const [matchups, picks, storedPicks] = await Promise.all([
    Promise.all(weeks.map(week => getLeagueMatchups(id, week))),
    isFull && draft
      ? getBestBallDraftPicks(draft.draft_id)
      : Promise.resolve([]),
    isFull
      ? Promise.resolve([])
      : prisma.bestBallDraftPick.findMany({
          where: { bestBallLeagueId: league.id },
          select: { sleeperId: true, position: true },
        }),
  ]);

  // Positions for the lineup: our player table first, since Sleeper scores a
  // player at his position now, then the draft's record of him for anyone the
  // table is missing. A Live-Week Sync reads the draft's record from what is
  // stored.
  const positionBySleeperId = new Map<string, string | null>();
  if (isFull) {
    for (const pick of picks) {
      positionBySleeperId.set(pick.player_id, pick.metadata?.position ?? null);
    }
  } else {
    for (const pick of storedPicks) {
      positionBySleeperId.set(
        pick.sleeperId,
        pick.position && pick.position !== '?' ? pick.position : null,
      );
    }
  }
  const sleeperIds = new Set([
    ...positionBySleeperId.keys(),
    ...matchups.flatMap(week =>
      week.flatMap(row => Object.keys(row.players_points ?? {})),
    ),
  ]);
  for (const player of await getPlayersBySleepersIds([...sleeperIds])) {
    if (player.position) {
      positionBySleeperId.set(player.sleeperId, player.position);
    }
  }

  // A failed lookup of a departed owner only costs the name. A Live-Week Sync
  // works out no owners beyond Sleeper's own, so it looks nobody up.
  const departedUsers = isFull
    ? await Promise.all(
        departedOwners({ rosters, users, picks }).map(owner =>
          getSleeperUser(owner).catch(() => null),
        ),
      )
    : [];

  const plan = planBestBallSync(
    {
      info,
      rosters,
      users: isFull ? users : [],
      departedUsers: departedUsers.filter(user => user !== null),
      draft: isFull ? draft : undefined,
      matchups: new Map(weeks.map((week, index) => [week, matchups[index]])),
      picks: isFull ? picks : [],
      positionBySleeperId,
    },
    { ownerToUserId: owners, teams: storedTeams },
    mode,
  );

  await writeBestBallSync(league.id, plan);

  // Read back rather than worked out, so rosters assigned by hand count.
  const unmatchedTeams = await prisma.bestBallTeam.count({
    where: { bestBallLeagueId: league.id, userId: null },
  });

  return { warnings: plan.warnings, unmatchedTeams };
}

/**
 * Writes a plan's changes for a league. A Full Sync replaces everything
 * stored; a Live-Week Sync replaces only the weeks it fetched and leaves the
 * draft alone.
 *
 * One transaction, so a page never reads a league half rewritten. The live
 * monitor and the hourly job can both sync the league in the same minute, so
 * the transaction first takes a lock on it and the second one waits.
 */
async function writeBestBallSync(
  bestBallLeagueId: string,
  plan: BestBallSyncPlan,
) {
  const isFull = plan.mode === 'full';
  const now = new Date();
  const draftPickWrites: PrismaPromise<unknown>[] = isFull
    ? [
        prisma.bestBallDraftPick.deleteMany({
          where: { bestBallLeagueId },
        }),
        prisma.bestBallDraftPick.createMany({
          data: plan.draftPicks.map(pick => ({
            ...pick,
            bestBallLeagueId,
          })),
        }),
      ]
    : [];

  await prisma.$transaction([
    prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bestBallLeagueId}))`,
    prisma.bestBallLeague.update({
      where: { id: bestBallLeagueId },
      data: {
        ...plan.league,
        lastSyncedAt: now,
        ...(isFull ? { lastFullSyncAt: now } : {}),
      },
    }),
    ...plan.teams.map(({ rosterId, data, weekScores }) =>
      prisma.bestBallTeam.upsert({
        where: {
          bestBallLeagueId_rosterId: { bestBallLeagueId, rosterId },
        },
        update: {
          ...data,
          weekScores: {
            deleteMany: isFull ? {} : { week: { in: plan.replacedWeeks } },
            create: weekScores,
          },
        },
        create: {
          ...data,
          rosterId,
          bestBallLeagueId,
          weekScores: { create: weekScores },
        },
      }),
    ),
    ...draftPickWrites,
  ]);
}

/**
 * Syncs the year's league if it is still running. The live score monitor and
 * the hourly job call this; a finished league never changes, so it is left
 * alone and only resynced from the admin page.
 *
 * @returns one message per warning or failure.
 */
export async function syncActiveBestBallLeagues(
  year: number,
  { trigger }: { trigger: BestBallSyncTrigger },
): Promise<string[]> {
  const leagues = await prisma.bestBallLeague.findMany({
    where: { season: { year }, isComplete: false },
  });
  if (leagues.length === 0) return [];

  const owners = await getOwnerToUserIdMap();
  const messages: string[] = [];
  for (const league of leagues) {
    try {
      const { warnings } = await syncBestBallLeague(league, {
        trigger,
        ownerToUserId: owners,
      });
      messages.push(...warnings.map(w => `"${league.name}": ${w}`));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      messages.push(`"${league.name}": ${msg}`);
    }
  }
  return messages;
}
