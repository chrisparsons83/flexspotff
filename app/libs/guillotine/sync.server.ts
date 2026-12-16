import {
  chooseSyncMode,
  departedOwners,
  weeksToFetch,
  planGuillotineSync,
  syncWeeks,
} from './plan';
import type { GuillotineSyncPlan, GuillotineSyncTrigger } from './plan';
import type { GuillotineLeague, Prisma, PrismaPromise } from '@prisma/client';
import { prisma } from '~/db.server';
import {
  getDraftPicksWithOwners,
  getGuillotineRosters,
  getLeagueDrafts,
  getLeagueInfo,
  getLeagueMatchups,
  getLeagueTransactions,
  getLeagueUsers,
  getProjections,
  getSleeperUser,
} from '~/libs/sleeper/api.server';
import { parseSleeperLeagueIdFromUrl } from '~/libs/sleeper/league-url';
import { getOwnerToUserIdMap } from '~/libs/sleeper/owners.server';
import type { SleeperProjectionsJson } from '~/libs/sleeper/schemas';

export type GuillotineSyncResult = {
  warnings: string[];
  unmatchedTeams: number;
};

/** Sleeper's league type for its own guillotine format. */
const SLEEPER_GUILLOTINE_TYPE = 3;

/**
 * Adds a guillotine league from its Sleeper URL and gives it a Full Sync. The
 * year, name and format all come from Sleeper, and the season is created the
 * first time a league for that year is added.
 */
export async function addGuillotineLeague(sleeperUrl: string) {
  const sleeperLeagueId = parseSleeperLeagueIdFromUrl(sleeperUrl);

  const existing = await prisma.guillotineLeague.findUnique({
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

  const season = await prisma.guillotineSeason.upsert({
    where: { year },
    update: {},
    create: { year },
  });

  const league = await prisma.guillotineLeague.create({
    data: {
      name: info.name,
      sleeperLeagueId,
      format:
        info.settings?.type === SLEEPER_GUILLOTINE_TYPE ? 'NATIVE' : 'MANUAL',
      teamCount: info.total_rosters ?? 0,
      guillotineSeasonId: season.id,
    },
  });

  // The league is kept even if its first sync fails, so the admin can retry
  // from its Sync button rather than add it again.
  try {
    const result = await syncGuillotineLeague(league, { trigger: 'admin' });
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

/** Fetches one week's projections, shared across leagues within a run. */
export type ProjectionsFetch = (
  year: number,
  week: number,
) => Promise<SleeperProjectionsJson>;

/**
 * A projections fetch that asks Sleeper once per week, however many leagues
 * are on it. A failure is shared too, and each league keeps its stored
 * projections.
 */
function sharedProjections(): ProjectionsFetch {
  const byWeek = new Map<string, Promise<SleeperProjectionsJson>>();
  return (year, week) => {
    const key = `${year}-${week}`;
    let pending = byWeek.get(key);
    if (!pending) {
      pending = getProjections(year, week);
      byWeek.set(key, pending);
    }
    return pending;
  };
}

export type GuillotineSyncOptions = {
  /** An admin's Sync or Resync is always a Full Sync. */
  trigger: GuillotineSyncTrigger;
  ownerToUserId?: Map<string, string>;
  projections?: ProjectionsFetch;
};

/**
 * Syncs one league from Sleeper.
 *
 * A Full Sync re-reads everything Sleeper has on the league - rosters, every
 * week's scores, the chop order, every transaction and the draft - and
 * replaces what is stored. It is how a league is first loaded, and it runs at
 * every Week Close, once a day, and whenever an admin asks.
 *
 * Every other run is a Live-Week Sync: rosters, plus the Live Week's and the
 * week before's scores and transactions, merged into what is stored. That is
 * about 7 requests a run where a Full Sync is up to 40, which matters when
 * the score monitor syncs every five minutes while games are on. Chops,
 * finish order and FAAB still come from the fresh rosters.
 *
 * A Live-Week Sync can't leave a league half-updated: chooseSyncMode only
 * allows one while the stored weeks are under a day old and no week has
 * closed since, and a fetched week missing a team keeps its stored rows.
 *
 * @returns warnings for the admin (things the data could not settle), and how
 * many teams are not matched to a member yet.
 */
export async function syncGuillotineLeague(
  league: GuillotineLeague,
  {
    trigger,
    ownerToUserId,
    projections: fetchProjections = getProjections,
  }: GuillotineSyncOptions,
): Promise<GuillotineSyncResult> {
  const id = league.sleeperLeagueId;
  const [info, rosters, owners, storedTeams] = await Promise.all([
    getLeagueInfo(id),
    getGuillotineRosters(id),
    ownerToUserId ? Promise.resolve(ownerToUserId) : getOwnerToUserIdMap(),
    prisma.guillotineTeam.findMany({
      where: { guillotineLeagueId: league.id },
      select: {
        rosterId: true,
        sleeperOwnerId: true,
        sleeperDisplayName: true,
        weekScores: {
          select: {
            week: true,
            points: true,
            players: true,
            starters: true,
            starterProjections: true,
          },
        },
      },
    }),
  ]);
  const mode = chooseSyncMode({
    info,
    stored: league,
    trigger,
    now: new Date(),
  });
  const isFull = mode === 'full';
  const { liveWeek } = syncWeeks(info);
  const weeks = weeksToFetch(info, mode);

  // Names and the draft only change before the season or when a manager
  // leaves, so a Live-Week Sync leaves them to the next Full Sync.
  const [users, drafts] = isFull
    ? await Promise.all([getLeagueUsers(id), getLeagueDrafts(id)])
    : [[], []];

  // A league only ever has the one draft; take the finished one if there is
  // one, so a mock draft left lying around is never read instead.
  const draft =
    drafts.find(d => d.status === 'complete') ?? drafts[0] ?? undefined;

  let projectionError: string | null = null;
  const [matchups, transactions, picks, projections] = await Promise.all([
    Promise.all(weeks.map(week => getLeagueMatchups(id, week))),
    Promise.all(weeks.map(leg => getLeagueTransactions(id, leg))),
    draft ? getDraftPicksWithOwners(draft.draft_id) : Promise.resolve([]),
    // Projections are a nice-to-have on top of real scores, so a failed fetch
    // is reported rather than allowed to stop the league syncing.
    liveWeek && info.season
      ? fetchProjections(Number(info.season), liveWeek).catch((e: unknown) => {
          projectionError = e instanceof Error ? e.message : String(e);
          return null;
        })
      : Promise.resolve(null),
  ]);

  const allTransactions = transactions.flat();

  // A failed lookup of a departed owner only costs the name. A Live-Week Sync
  // works out no owners beyond Sleeper's own, so it looks nobody up.
  const departedUsers = isFull
    ? await Promise.all(
        departedOwners({
          rosters,
          users,
          picks,
          transactions: allTransactions,
        }).map(owner => getSleeperUser(owner).catch(() => null)),
      )
    : [];

  const plan = planGuillotineSync(
    {
      info,
      rosters,
      users,
      departedUsers: departedUsers.filter(user => user !== null),
      draft,
      matchups: new Map(weeks.map((week, index) => [week, matchups[index]])),
      transactions: allTransactions,
      picks,
      projections,
      projectionError,
    },
    { format: league.format, ownerToUserId: owners, teams: storedTeams },
    mode,
  );

  await writeGuillotineSync(league.id, plan);

  // Read back rather than worked out, so rosters assigned by hand count.
  const unmatchedTeams = await prisma.guillotineTeam.count({
    where: { guillotineLeagueId: league.id, userId: null },
  });

  return { warnings: plan.warnings, unmatchedTeams };
}

/**
 * Writes a plan's changes for a league. A Full Sync replaces everything
 * stored; a Live-Week Sync replaces only the weeks it fetched, adds or updates
 * the transactions it fetched, and leaves the draft alone.
 *
 * One transaction, so a page never reads a league half rewritten. The live
 * monitor and the hourly job can both sync a league in the same minute, and
 * two rewrites interleaving would trip over each other's inserts, so the
 * transaction first takes a lock on this league and the second one waits.
 */
async function writeGuillotineSync(
  guillotineLeagueId: string,
  plan: GuillotineSyncPlan,
) {
  const isFull = plan.mode === 'full';
  const now = new Date();
  const transactions = plan.transactions.map(t => ({
    ...t,
    adds: t.adds as Prisma.InputJsonValue | undefined,
    drops: t.drops as Prisma.InputJsonValue | undefined,
  }));

  // A Live-Week Sync fetched only two legs, so it adds or updates those
  // without deleting the rest, and it never fetched the draft.
  const transactionAndDraftWrites: PrismaPromise<unknown>[] = isFull
    ? [
        prisma.guillotineTransaction.deleteMany({
          where: { guillotineLeagueId },
        }),
        prisma.guillotineTransaction.createMany({
          data: transactions.map(t => ({ ...t, guillotineLeagueId })),
        }),
        prisma.guillotineDraftPick.deleteMany({
          where: { guillotineLeagueId },
        }),
        prisma.guillotineDraftPick.createMany({
          data: plan.draftPicks.map(pick => ({
            ...pick,
            guillotineLeagueId,
          })),
        }),
      ]
    : transactions.map(t =>
        prisma.guillotineTransaction.upsert({
          where: {
            guillotineLeagueId_sleeperTransactionId: {
              guillotineLeagueId,
              sleeperTransactionId: t.sleeperTransactionId,
            },
          },
          update: t,
          create: { ...t, guillotineLeagueId },
        }),
      );

  await prisma.$transaction([
    prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${guillotineLeagueId}))`,
    prisma.guillotineLeague.update({
      where: { id: guillotineLeagueId },
      data: {
        ...plan.league,
        lastSyncedAt: now,
        ...(isFull ? { lastFullSyncAt: now } : {}),
      },
    }),
    ...plan.teams.map(({ rosterId, data, weekScores }) =>
      prisma.guillotineTeam.upsert({
        where: {
          guillotineLeagueId_rosterId: { guillotineLeagueId, rosterId },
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
          guillotineLeagueId,
          weekScores: { create: weekScores },
        },
      }),
    ),
    ...transactionAndDraftWrites,
  ]);
}

/**
 * Syncs every league of a year that is still running. The live score monitor
 * and the hourly job call this; finished leagues never change, so they are
 * left alone and only resynced from the admin page.
 *
 * Projections are fetched once per week for every league on it.
 *
 * Unmatched members are left out of what this returns: they are the admin
 * page's to show, and would otherwise be logged every five minutes.
 *
 * @returns one message per league that failed or could not settle its chops.
 */
export async function syncActiveGuillotineLeagues(
  year: number,
  { trigger }: { trigger: GuillotineSyncTrigger },
): Promise<string[]> {
  const leagues = await prisma.guillotineLeague.findMany({
    where: { season: { year }, isComplete: false },
  });
  if (leagues.length === 0) return [];

  // Read once for every league - it walks the whole member table.
  const owners = await getOwnerToUserIdMap();
  const projections = sharedProjections();
  const messages: string[] = [];

  await Promise.all(
    leagues.map(async league => {
      try {
        const { warnings } = await syncGuillotineLeague(league, {
          trigger,
          ownerToUserId: owners,
          projections,
        });
        messages.push(...warnings.map(w => `"${league.name}": ${w}`));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        messages.push(`"${league.name}": ${msg}`);
      }
    }),
  );

  return messages;
}
