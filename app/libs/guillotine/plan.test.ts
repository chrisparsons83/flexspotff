import type {
  GuillotineSleeperData,
  GuillotineSyncPlan,
  StoredGuillotineLeague,
  StoredGuillotineWeek,
} from './plan';
import {
  chooseSyncMode,
  departedOwners,
  planGuillotineSync,
  syncWeeks,
} from './plan';
import type {
  SleeperGuillotineRostersJson,
  SleeperMatchupJson,
  SleeperTransaction,
} from '~/libs/sleeper/schemas';

type Roster = SleeperGuillotineRostersJson[number];
type MatchupRow = SleeperMatchupJson[number];

const roster = (rosterId: number, extra: Partial<Roster> = {}): Roster => ({
  roster_id: rosterId,
  owner_id: `owner-${rosterId}`,
  players: ['p1'],
  starters: null,
  settings: null,
  ...extra,
});

const row = (
  rosterId: number,
  points: number,
  extra: Partial<MatchupRow> = {},
): MatchupRow => ({
  roster_id: rosterId,
  points,
  matchup_id: null,
  starters: [`s${rosterId}`],
  starters_points: [points],
  players: ['p1'],
  ...extra,
});

const transaction = (
  id: string,
  leg: number,
  extra: Partial<SleeperTransaction> = {},
): SleeperTransaction => ({
  type: 'waiver',
  status: 'complete',
  transaction_id: id,
  leg,
  creator: 'owner-1',
  roster_ids: [1],
  settings: { waiver_bid: 5, seq: 1 },
  metadata: null,
  adds: { p9: 1 },
  drops: null,
  status_updated: 1_700_000_000_000,
  ...extra,
});

/**
 * A native three-team league with week 2 scored and week 3 live: roster 3
 * was chopped in week 1, roster 2 in week 2.
 */
function sleeperData(
  extra: Partial<GuillotineSleeperData> = {},
): GuillotineSleeperData {
  return {
    info: {
      name: 'The Guillotine',
      season: '2026',
      status: 'in_season',
      total_rosters: 3,
      scoring_settings: { rec: 0.5 },
      settings: { last_scored_leg: 2, waiver_budget: 100 },
    },
    rosters: [
      roster(1, {
        starters: ['live1', null],
        settings: { waiver_budget_used: 12 },
      }),
      roster(2, { players: [], settings: { eliminated: 2 } }),
      roster(3, { players: [], settings: { eliminated: 1 } }),
    ],
    users: [
      { user_id: 'owner-1', display_name: 'One' },
      { user_id: 'owner-2', username: 'two' },
      { user_id: 'owner-3', display_name: 'Three' },
    ],
    departedUsers: [],
    draft: undefined,
    matchups: new Map([
      [1, [row(1, 100), row(2, 90), row(3, 80)]],
      [2, [row(1, 110), row(2, 70), row(3, 0, { players: [] })]],
      [
        3,
        [
          row(1, 20, { starters: null, starters_points: null }),
          row(2, 0, { players: [] }),
          row(3, 0, { players: [] }),
        ],
      ],
    ]),
    transactions: [],
    picks: [],
    projections: { live1: { rec: 6 } },
    projectionError: null,
    ...extra,
  };
}

const storedWeek = (
  week: number,
  points: number,
  extra: Partial<StoredGuillotineWeek> = {},
): StoredGuillotineWeek => ({
  week,
  points,
  players: ['p1'],
  starters: ['s'],
  starterProjections: [],
  ...extra,
});

const storedTeam = (
  rosterId: number,
  weekScores: StoredGuillotineWeek[],
): StoredGuillotineLeague['teams'][number] => ({
  rosterId,
  sleeperOwnerId: `owner-${rosterId}`,
  sleeperDisplayName: `Stored ${rosterId}`,
  weekScores,
});

function stored(
  extra: Partial<StoredGuillotineLeague> = {},
): StoredGuillotineLeague {
  return {
    format: 'NATIVE',
    ownerToUserId: new Map([
      ['owner-1', 'user-1'],
      ['owner-2', 'user-2'],
      ['owner-3', 'user-3'],
    ]),
    teams: [],
    ...extra,
  };
}

const team = (plan: GuillotineSyncPlan, rosterId: number) => {
  const found = plan.teams.find(t => t.rosterId === rosterId);
  if (!found) throw new Error(`No team for roster ${rosterId}`);
  return found;
};

describe('planGuillotineSync', () => {
  it('keeps week scores only for the weeks a team was alive', () => {
    const plan = planGuillotineSync(sleeperData(), stored());

    expect(team(plan, 1).weekScores.map(w => w.week)).toEqual([1, 2, 3]);
    expect(team(plan, 2).weekScores.map(w => w.week)).toEqual([1, 2]);
    expect(team(plan, 3).weekScores.map(w => w.week)).toEqual([1]);
    expect(team(plan, 2).data.choppedWeek).toBe(2);
    expect(team(plan, 1).data.waiverBudgetUsed).toBe(12);
  });

  it("projects the live week's starters, falling back to the roster's lineup", () => {
    const plan = planGuillotineSync(sleeperData(), stored());
    const [week1, , week3] = team(plan, 1).weekScores;

    expect(week3.starters).toEqual(['live1', '0']);
    expect(week3.starterProjections).toEqual([3, 0]);
    expect(week1.starters).toEqual(['s1']);
    expect(week1.starterProjections).toEqual([]);
  });

  it('keeps the stored projections when the fetch failed, and warns', () => {
    const plan = planGuillotineSync(
      sleeperData({ projections: null, projectionError: 'timed out' }),
      stored({
        teams: [
          storedTeam(1, [
            storedWeek(3, 15, {
              starters: ['live1', '0'],
              starterProjections: [9],
            }),
          ]),
        ],
      }),
    );

    expect(team(plan, 1).weekScores[2].starterProjections).toEqual([9, 0]);
    expect(plan.warnings).toContain(
      'Week 3 projections could not be loaded (timed out), so the chop line shows points only.',
    );
  });

  it('leaves a hand-assigned member alone when no owner can be found', () => {
    const data = sleeperData();
    data.rosters[2] = { ...data.rosters[2], owner_id: null };
    const plan = planGuillotineSync(data, stored());

    expect(team(plan, 3).data).not.toHaveProperty('userId');
    expect(team(plan, 3).data.sleeperOwnerId).toBeNull();
    expect(team(plan, 1).data.userId).toBe('user-1');
    expect(team(plan, 1).data.sleeperDisplayName).toBe('One');
    expect(team(plan, 2).data.sleeperDisplayName).toBe('two');
  });

  it('names a departed owner from their own lookup', () => {
    const data = sleeperData({
      departedUsers: [{ user_id: 'gone', display_name: 'Gone' }],
    });
    data.rosters[2] = { ...data.rosters[2], owner_id: null };
    data.picks = [
      { round: 1, roster_id: 3, player_id: 'p', picked_by: 'gone', pick_no: 3 },
    ];
    const plan = planGuillotineSync(data, stored());

    expect(team(plan, 3).data.sleeperOwnerId).toBe('gone');
    expect(team(plan, 3).data.sleeperDisplayName).toBe('Gone');
    expect(team(plan, 3).data.userId).toBeNull();
  });

  it("takes draft slots from the draft's roster order first", () => {
    const plan = planGuillotineSync(
      sleeperData({
        draft: {
          draft_id: 'd1',
          status: 'complete',
          slot_to_roster_id: { '1': 2, '2': null },
          draft_order: { 'owner-1': 3 },
        },
        picks: [
          {
            round: 1,
            roster_id: 3,
            player_id: 'a',
            picked_by: null,
            pick_no: 1,
          },
          {
            round: 2,
            roster_id: 3,
            player_id: 'b',
            picked_by: null,
            pick_no: 4,
          },
        ],
      }),
      stored(),
    );

    expect(team(plan, 2).data.draftSlot).toBe(1);
    expect(team(plan, 1).data.draftSlot).toBe(3);
    expect(team(plan, 3).data.draftSlot).toBe(1);
    expect(plan.league.sleeperDraftId).toBe('d1');
    expect(plan.draftPicks).toEqual([
      { pickNo: 1, round: 1, rosterId: 3, sleeperId: 'a' },
      { pickNo: 4, round: 2, rosterId: 3, sleeperId: 'b' },
    ]);
  });

  it('writes a transaction two legs both carry once, from the first leg', () => {
    const plan = planGuillotineSync(
      sleeperData({
        transactions: [
          transaction('t1', 1),
          transaction('t2', 2),
          transaction('t1', 2),
        ],
      }),
      stored(),
    );

    expect(plan.transactions.map(t => [t.sleeperTransactionId, t.leg])).toEqual(
      [
        ['t1', 1],
        ['t2', 2],
      ],
    );
    expect(plan.transactions[0]).toMatchObject({
      type: 'waiver',
      bid: 5,
      seq: 1,
      notes: null,
      adds: { p9: 1 },
      processedAt: new Date(1_700_000_000_000),
    });
  });

  it('sets the league from its info, not complete before the final', () => {
    const plan = planGuillotineSync(sleeperData(), stored());

    expect(plan.league).toEqual({
      name: 'The Guillotine',
      sleeperDraftId: null,
      teamCount: 3,
      waiverBudget: 100,
      scoringSettings: { rec: 0.5 },
      lastScoredWeek: 2,
      isComplete: false,
    });
  });
});

describe('planGuillotineSync, Live-Week Sync', () => {
  /**
   * What a Live-Week Sync fetches for the league in sleeperData: weeks 2 and
   * 3 only, and no users or draft.
   */
  const liveWeekData = (extra: Partial<GuillotineSleeperData> = {}) => {
    const data = sleeperData({ users: [], ...extra });
    data.matchups.delete(1);
    return data;
  };

  /** What the last sync stored: weeks 1 and 2 for both chopped teams too. */
  const storedTeams = () => [
    storedTeam(1, [storedWeek(1, 100), storedWeek(2, 110)]),
    storedTeam(2, [storedWeek(1, 90), storedWeek(2, 70)]),
    storedTeam(3, [storedWeek(1, 80)]),
  ];

  it('replaces only the weeks it fetched, and leaves the draft alone', () => {
    const plan = planGuillotineSync(
      liveWeekData(),
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([2, 3]);
    expect(team(plan, 1).weekScores.map(w => [w.week, w.points])).toEqual([
      [2, 110],
      [3, 20],
    ]);
    expect(team(plan, 2).weekScores.map(w => w.week)).toEqual([2]);
    expect(team(plan, 3).weekScores).toEqual([]);
    expect(team(plan, 2).data.choppedWeek).toBe(2);
    expect(team(plan, 2).data.finish).toBe(2);
    expect(team(plan, 1).data).not.toHaveProperty('draftSlot');
    expect(plan.league).not.toHaveProperty('sleeperDraftId');
    expect(plan.draftPicks).toEqual([]);
  });

  it('keeps the stored rows for a week that comes back empty or missing a team, and warns', () => {
    const data = liveWeekData();
    data.matchups.set(2, [row(1, 0)]);
    data.matchups.set(3, []);
    const plan = planGuillotineSync(
      data,
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([]);
    expect(team(plan, 1).weekScores).toEqual([]);
    expect(team(plan, 2).data.choppedWeek).toBe(2);
    expect(plan.warnings).toEqual([
      'Sleeper sent no week 2 row for roster 2, so the stored scores were kept.',
      'Sleeper sent no rows for week 3, so the stored scores were kept.',
    ]);
  });

  it('keeps a week whose answer is missing a team, even with chopped teams filling the count', () => {
    const data = liveWeekData();
    // As many rows as are stored, but roster 1's is missing.
    data.matchups.set(2, [row(2, 70), row(3, 0, { players: [] })]);
    const plan = planGuillotineSync(
      data,
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([3]);
    expect(plan.warnings).toEqual([
      'Sleeper sent no week 2 row for roster 1, so the stored scores were kept.',
    ]);
  });

  it("takes Sleeper's roster owner, and otherwise keeps the stored one", () => {
    const data = liveWeekData({
      // A move by someone else would make them the owner in a Full Sync.
      transactions: [
        transaction('t1', 2, { creator: 'mover', roster_ids: [3] }),
      ],
    });
    data.rosters[1] = { ...data.rosters[1], owner_id: 'owner-new' };
    data.rosters[2] = { ...data.rosters[2], owner_id: null };
    const plan = planGuillotineSync(
      data,
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(team(plan, 1).data).toMatchObject({
      sleeperOwnerId: 'owner-1',
      sleeperDisplayName: 'Stored 1',
      userId: 'user-1',
    });
    expect(team(plan, 2).data).toMatchObject({
      sleeperOwnerId: 'owner-new',
      sleeperDisplayName: null,
      userId: null,
    });
    expect(team(plan, 3).data).not.toHaveProperty('sleeperOwnerId');
    expect(team(plan, 3).data).not.toHaveProperty('sleeperDisplayName');
    expect(team(plan, 3).data).not.toHaveProperty('userId');
  });

  it('dates a manual chop from stored weeks it did not fetch', () => {
    const data = liveWeekData();
    data.rosters[2] = roster(3, { players: [] });
    const plan = planGuillotineSync(
      data,
      stored({ format: 'MANUAL', teams: storedTeams() }),
      'live-week',
    );

    expect(team(plan, 3).data.choppedWeek).toBe(1);
    expect(plan.warnings).toEqual([]);
  });
});

describe('syncWeeks', () => {
  it('asks for every scored week and the live one', () => {
    expect(
      syncWeeks({
        name: 'L',
        status: 'in_season',
        settings: { last_scored_leg: 2 },
      }),
    ).toEqual({
      lastScoredWeek: 2,
      throughWeek: 3,
      weekNumbers: [1, 2, 3],
      liveWeek: 3,
    });
  });

  it('has no live week once the season is complete', () => {
    expect(
      syncWeeks({
        name: 'L',
        status: 'complete',
        settings: { last_scored_leg: 18 },
      }).liveWeek,
    ).toBeNull();
  });
});

describe('departedOwners', () => {
  it('lists owners found elsewhere who are not in the users list', () => {
    expect(
      departedOwners({
        rosters: [roster(1), roster(2, { owner_id: null })],
        users: [{ user_id: 'owner-1' }],
        picks: [],
        transactions: [
          transaction('t1', 1, { creator: 'gone', roster_ids: [2] }),
        ],
      }),
    ).toEqual(['gone']);
  });
});

describe('chooseSyncMode', () => {
  // Week 4 scored, week 5 live, and a Full Sync an hour ago.
  const now = new Date('2026-10-08T18:05:00Z');
  const mode = (extra: Partial<Parameters<typeof chooseSyncMode>[0]> = {}) =>
    chooseSyncMode({
      info: {
        name: 'L',
        status: 'in_season',
        settings: { last_scored_leg: 4 },
      },
      stored: {
        lastScoredWeek: 4,
        lastFullSyncAt: new Date('2026-10-08T17:05:00Z'),
      },
      trigger: 'monitor',
      now,
      ...extra,
    });

  it('is a Live-Week Sync mid-week', () => {
    expect(mode()).toBe('live-week');
  });

  it('is a Full Sync at Week Close', () => {
    expect(
      mode({
        info: {
          name: 'L',
          status: 'in_season',
          settings: { last_scored_leg: 5 },
        },
      }),
    ).toBe('full');
  });

  it('is a Full Sync when none has been stored yet', () => {
    expect(mode({ stored: { lastScoredWeek: 4, lastFullSyncAt: null } })).toBe(
      'full',
    );
  });

  it('is a Full Sync once the last one is over 24 hours old', () => {
    const at = (iso: string) =>
      mode({ stored: { lastScoredWeek: 4, lastFullSyncAt: new Date(iso) } });

    expect(at('2026-10-07T18:06:00Z')).toBe('live-week');
    expect(at('2026-10-07T18:04:00Z')).toBe('full');
  });

  it("is a Full Sync on the hourly job's 10:00 UTC run only", () => {
    expect(
      mode({ trigger: 'hourly', now: new Date('2026-10-08T10:40:00Z') }),
    ).toBe('full');
    expect(
      mode({ trigger: 'hourly', now: new Date('2026-10-08T11:40:00Z') }),
    ).toBe('live-week');
    expect(
      mode({ trigger: 'monitor', now: new Date('2026-10-08T10:40:00Z') }),
    ).toBe('live-week');
  });

  it('is a Full Sync whenever an admin asks', () => {
    expect(mode({ trigger: 'admin' })).toBe('full');
  });

  it('is a Full Sync while the week 17 final is being played', () => {
    expect(
      mode({
        info: {
          name: 'L',
          status: 'in_season',
          settings: { last_scored_leg: 16 },
        },
        stored: { lastScoredWeek: 16, lastFullSyncAt: now },
      }),
    ).toBe('full');
  });

  it('is a Full Sync for the week 17 final', () => {
    expect(
      mode({
        info: {
          name: 'L',
          status: 'in_season',
          settings: { last_scored_leg: 17 },
        },
        stored: { lastScoredWeek: 17, lastFullSyncAt: now },
      }),
    ).toBe('full');
  });
});
