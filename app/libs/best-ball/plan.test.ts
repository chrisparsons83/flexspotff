import type {
  BestBallSleeperData,
  BestBallSyncPlan,
  StoredBestBallLeague,
  StoredBestBallWeek,
} from './plan';
import {
  chooseSyncMode,
  planBestBallSync,
  syncWeeks,
  weeksToFetch,
} from './plan';
import type {
  SleeperGuillotineRostersJson,
  SleeperMatchupJson,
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
  points: 0,
  matchup_id: null,
  starters: [],
  starters_points: [],
  players: ['p1'],
  players_points: { qb: points },
  ...extra,
});

function sleeperData(
  extra: Partial<BestBallSleeperData> = {},
): BestBallSleeperData {
  return {
    info: {
      name: 'Best Ball',
      season: '2026',
      status: 'in_season',
      total_rosters: 2,
      roster_positions: ['QB'],
      settings: { last_scored_leg: 2 },
    },
    rosters: [roster(1), roster(2)],
    users: [
      { user_id: 'owner-1', display_name: 'One' },
      { user_id: 'owner-2', username: 'two' },
    ],
    departedUsers: [],
    draft: undefined,
    matchups: new Map([
      [1, [row(1, 100), row(2, 90)]],
      [2, [row(1, 110), row(2, 70)]],
      [3, [row(1, 20), row(2, 10)]],
    ]),
    picks: [],
    positionBySleeperId: new Map([['qb', 'QB']]),
    ...extra,
  };
}

const storedWeek = (
  week: number,
  points: number,
  extra: Partial<StoredBestBallWeek> = {},
): StoredBestBallWeek => ({
  week,
  points,
  starters: ['qb'],
  startingPlayerPoints: [points],
  ...extra,
});

const storedTeam = (
  rosterId: number,
  weekScores: StoredBestBallWeek[],
): StoredBestBallLeague['teams'][number] => ({
  rosterId,
  sleeperOwnerId: `owner-${rosterId}`,
  sleeperDisplayName: `Stored ${rosterId}`,
  weekScores,
});

function stored(
  extra: Partial<StoredBestBallLeague> = {},
): StoredBestBallLeague {
  return {
    ownerToUserId: new Map([
      ['owner-1', 'user-1'],
      ['owner-2', 'user-2'],
    ]),
    teams: [],
    ...extra,
  };
}

const team = (plan: BestBallSyncPlan, rosterId: number) => {
  const found = plan.teams.find(t => t.rosterId === rosterId);
  if (!found) throw new Error(`No team for roster ${rosterId}`);
  return found;
};

describe('planBestBallSync', () => {
  it('scores each week from the optimal lineup and totals every week', () => {
    const plan = planBestBallSync(sleeperData(), stored());

    expect(team(plan, 1).weekScores.map(w => [w.week, w.points])).toEqual([
      [1, 100],
      [2, 110],
      [3, 20],
    ]);
    expect(team(plan, 2).weekScores.map(w => [w.week, w.points])).toEqual([
      [1, 90],
      [2, 70],
      [3, 10],
    ]);
    expect(team(plan, 1).data).toMatchObject({
      sleeperOwnerId: 'owner-1',
      sleeperDisplayName: 'One',
      userId: 'user-1',
      draftSlot: null,
      pointsFor: 230,
      finish: null,
    });
    expect(team(plan, 2).data).toMatchObject({
      sleeperOwnerId: 'owner-2',
      sleeperDisplayName: 'two',
      userId: 'user-2',
      pointsFor: 170,
      finish: null,
    });
    expect(plan.league).toEqual({
      name: 'Best Ball',
      sleeperDraftId: null,
      teamCount: 2,
      lastScoredWeek: 2,
      isComplete: false,
    });
  });

  it('reads owners, draft slots and picks on a Full Sync', () => {
    const data = sleeperData({
      users: [{ user_id: 'owner-1', display_name: 'One' }],
      departedUsers: [{ user_id: 'gone', display_name: 'Gone' }],
      draft: {
        draft_id: 'd1',
        status: 'complete',
        draft_order: { 'owner-1': 2 },
      },
      picks: [
        {
          pick_no: 1,
          round: 1,
          draft_slot: 1,
          roster_id: 2,
          player_id: 'qb',
          picked_by: 'gone',
          metadata: {
            first_name: 'A',
            last_name: 'B',
            position: 'QB',
            team: 'KC',
          },
        },
      ],
    });
    data.rosters[1] = roster(2, { owner_id: null });

    const plan = planBestBallSync(data, stored());

    expect(team(plan, 1).data.draftSlot).toBe(2);
    expect(team(plan, 2).data).toMatchObject({
      sleeperOwnerId: 'gone',
      sleeperDisplayName: 'Gone',
      draftSlot: 1,
    });
    expect(plan.league.sleeperDraftId).toBe('d1');
    expect(plan.draftPicks).toEqual([
      {
        pickNo: 1,
        round: 1,
        draftSlot: 1,
        rosterId: 2,
        sleeperId: 'qb',
        position: 'QB',
        playerName: 'A B',
        nflTeam: 'KC',
      },
    ]);
  });

  it('leaves a hand-assigned member alone when no owner can be found', () => {
    const data = sleeperData();
    data.rosters[1] = roster(2, { owner_id: null });

    const plan = planBestBallSync(data, stored());

    expect(team(plan, 2).data).not.toHaveProperty('userId');
    expect(team(plan, 2).data).toMatchObject({
      sleeperOwnerId: null,
      sleeperDisplayName: null,
    });
  });

  it('sets finish only from a complete season, and ranks by points for', () => {
    const plan = planBestBallSync(
      sleeperData({
        info: {
          name: 'Best Ball',
          season: '2026',
          status: 'complete',
          total_rosters: 2,
          roster_positions: ['QB'],
          settings: { last_scored_leg: 18 },
        },
      }),
      stored(),
    );

    expect(team(plan, 1).data.finish).toBe(1);
    expect(team(plan, 2).data.finish).toBe(2);
    expect(plan.league.isComplete).toBe(true);
  });
});

describe('planBestBallSync, Live-Week Sync', () => {
  const liveWeekData = (extra: Partial<BestBallSleeperData> = {}) => {
    const data = sleeperData({ users: [], ...extra });
    data.matchups.delete(1);
    return data;
  };

  const storedTeams = () => [
    storedTeam(1, [storedWeek(1, 100), storedWeek(2, 105)]),
    storedTeam(2, [storedWeek(1, 90), storedWeek(2, 70)]),
  ];

  it('replaces only fetched weeks, leaves the draft alone, and totals stored and fetched weeks', () => {
    const plan = planBestBallSync(
      liveWeekData(),
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([2, 3]);
    expect(team(plan, 1).weekScores.map(w => [w.week, w.points])).toEqual([
      [2, 110],
      [3, 20],
    ]);
    expect(team(plan, 2).weekScores.map(w => [w.week, w.points])).toEqual([
      [2, 70],
      [3, 10],
    ]);
    expect(team(plan, 1).data.pointsFor).toBe(100 + 110 + 20);
    expect(team(plan, 2).data.pointsFor).toBe(90 + 70 + 10);
    expect(team(plan, 1).data).toMatchObject({
      sleeperOwnerId: 'owner-1',
      sleeperDisplayName: 'Stored 1',
      userId: 'user-1',
    });
    expect(team(plan, 1).data).not.toHaveProperty('draftSlot');
    expect(team(plan, 1).data).not.toHaveProperty('finish');
    expect(plan.league).not.toHaveProperty('sleeperDraftId');
    expect(plan.league).not.toHaveProperty('isComplete');
    expect(plan.draftPicks).toEqual([]);
  });

  it('keeps the stored rows for a week that comes back empty or missing a team, and warns', () => {
    const data = liveWeekData();
    data.matchups.set(2, [row(1, 0)]);
    data.matchups.set(3, []);
    const plan = planBestBallSync(
      data,
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([]);
    expect(team(plan, 1).weekScores).toEqual([]);
    expect(team(plan, 1).data.pointsFor).toBe(100 + 105);
    expect(team(plan, 2).data.pointsFor).toBe(90 + 70);
    expect(plan.warnings).toEqual([
      'Sleeper sent no week 2 row for roster 2, so the stored scores were kept.',
      'Sleeper sent no rows for week 3, so the stored scores were kept.',
    ]);
  });

  it('keeps the stored rows for a Live Week that comes back all zeros, and warns', () => {
    const data = liveWeekData();
    data.matchups.set(3, [row(1, 0), row(2, 0)]);
    const stored3 = [
      storedTeam(1, [
        storedWeek(1, 100),
        storedWeek(2, 105),
        storedWeek(3, 15),
      ]),
      storedTeam(2, [storedWeek(1, 90), storedWeek(2, 70), storedWeek(3, 5)]),
    ];
    const plan = planBestBallSync(
      data,
      stored({ teams: stored3 }),
      'live-week',
    );

    expect(plan.replacedWeeks).toEqual([2]);
    expect(team(plan, 1).data.pointsFor).toBe(100 + 110 + 15);
    expect(plan.warnings).toEqual([
      'Sleeper sent only zero scores for week 3, so the stored scores were kept.',
    ]);
  });

  it("takes Sleeper's roster owner, and otherwise keeps the stored owner", () => {
    const data = liveWeekData();
    data.rosters[0] = roster(1, { owner_id: 'owner-new' });
    data.rosters[1] = roster(2, { owner_id: null });
    const plan = planBestBallSync(
      data,
      stored({ teams: storedTeams() }),
      'live-week',
    );

    expect(team(plan, 1).data).toMatchObject({
      sleeperOwnerId: 'owner-new',
      sleeperDisplayName: null,
      userId: null,
    });
    expect(team(plan, 2).data).not.toHaveProperty('sleeperOwnerId');
    expect(team(plan, 2).data).not.toHaveProperty('sleeperDisplayName');
    expect(team(plan, 2).data).not.toHaveProperty('userId');
  });
});

describe('syncWeeks', () => {
  it('asks for every scored week and the live one', () => {
    expect(
      syncWeeks({
        name: 'Best Ball',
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
        name: 'Best Ball',
        status: 'complete',
        settings: { last_scored_leg: 18 },
      }).liveWeek,
    ).toBeNull();
  });
});

describe('weeksToFetch', () => {
  const info = {
    name: 'Best Ball',
    status: 'in_season',
    settings: { last_scored_leg: 2 },
  };

  it('fetches every week on a Full Sync', () => {
    expect(weeksToFetch(info, 'full')).toEqual([1, 2, 3]);
  });

  it('fetches only the Live Week and the week before on a Live-Week Sync', () => {
    expect(weeksToFetch(info, 'live-week')).toEqual([2, 3]);
  });

  it('fetches every week when there is no Live Week', () => {
    expect(
      weeksToFetch(
        {
          name: 'Best Ball',
          status: 'complete',
          settings: { last_scored_leg: 18 },
        },
        'live-week',
      ),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });
});

describe('chooseSyncMode', () => {
  // Week 4 scored, week 5 live, and a Full Sync an hour ago.
  const now = new Date('2026-10-08T18:05:00Z');
  const mode = (extra: Partial<Parameters<typeof chooseSyncMode>[0]> = {}) =>
    chooseSyncMode({
      info: {
        name: 'Best Ball',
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
          name: 'Best Ball',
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
          name: 'Best Ball',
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
          name: 'Best Ball',
          status: 'in_season',
          settings: { last_scored_leg: 17 },
        },
        stored: { lastScoredWeek: 17, lastFullSyncAt: now },
      }),
    ).toBe('full');
  });
});
