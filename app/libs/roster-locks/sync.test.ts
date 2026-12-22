import losers2020 from '../../../test/fixtures/sleeper/losers-bracket-2020-admiral.json';
import winners2020 from '../../../test/fixtures/sleeper/winners-bracket-2020-admiral.json';
import { lockEliminatedTeams } from './sync.server';
import { ClientError } from 'graphql-request';
import { DateTime } from 'luxon';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import * as adminAlerts from '~/libs/admin-alerts.server';
import type { SleeperBracketEntry } from '~/libs/bracket';
import * as syncs from '~/libs/syncs.server';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/libs/admin-alerts.server', () => ({ postAdminAlert: vi.fn() }));
vi.mock('~/libs/syncs.server', () => ({ syncNflGameWeek: vi.fn() }));

/*
 * A real twelve-team postseason. Byes are 7 and 3 in the winners bracket, 10
 * and 12 in the losers one.
 *
 *   Winners: round 1 eliminates 1 and 6, round 2 eliminates 7 and 3, and the
 *   5th-place game is 1 v 6.
 *   Losers: round 1 eliminates 4 and 2, round 2 eliminates 10 and 12, and the
 *   placement game is 4 v 2.
 */
const ROUND_1 = [1, 2, 4, 6];
const ROUND_2 = [3, 7, 10, 12];

const TOKEN = 'header.secret-payload.signature';
const pacific = (iso: string) =>
  DateTime.fromISO(iso, { zone: 'America/Los_Angeles' }).toJSDate();

// Week 15 of 2026 ends on Monday 21 December, week 16 a week later.
const MONDAY_15 = pacific('2026-12-21T21:30');
const TUESDAY_15 = pacific('2026-12-22T21:00');
const MONDAY_16 = pacific('2026-12-28T21:30');

/** Round results after `round` are taken away, as Sleeper has them before. */
const decidedThrough = (
  bracket: SleeperBracketEntry[],
  round: number,
): SleeperBracketEntry[] =>
  bracket.map(game =>
    game.r <= round ? game : { ...game, w: undefined, l: undefined },
  );

/**
 * Final points for one round's games, as Sleeper's matchups show them once the
 * games are over. The team the bracket advances scores 120 and the other 90,
 * except in the losers bracket, where the advancing team is the lower scorer.
 */
const finalPoints = (
  bracket: SleeperBracketEntry[],
  round: number,
  isWinners: boolean,
) =>
  bracket
    .filter(game => game.r === round && game.t1 != null && game.t2 != null)
    .flatMap(game =>
      [game.t1!, game.t2!].map(roster => ({
        roster_id: roster,
        matchup_id: game.m,
        points: (roster === game.w) === isWinners ? 120 : 90,
        starters: [],
        starters_points: [],
      })),
    );

type League = {
  winners: SleeperBracketEntry[] | null;
  losers: SleeperBracketEntry[] | null;
  rosters: Record<number, Record<string, number>>;
  /** Each week's matchups, by week. A week not listed has none. */
  matchups: Record<number, ReturnType<typeof finalPoints>>;
};

describe('lockEliminatedTeams', () => {
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };
  const alerts = vi.mocked(adminAlerts.postAdminAlert);

  /** Sleeper, by its league ID. */
  let sleeper: Record<string, League>;
  let writes: { league: string; roster: number; sent: object }[];
  /** Overrides what a mutation answers, by roster. */
  let answer: (league: string, roster: number) => unknown;

  const fakeFetch = async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => ({
      ok: status < 400,
      status,
      json: async () => body,
    });

    if (url.endsWith('/graphql')) {
      const { variables } = JSON.parse(init!.body as string);
      const { leagueId, rosterId, k_settings, v_settings } = variables;
      const sent = Object.fromEntries(
        k_settings.map((key: string, i: number) => [key, v_settings[i]]),
      );
      writes.push({ league: leagueId, roster: rosterId, sent });
      const custom = answer(leagueId, rosterId);
      if (custom) return reply(custom);
      sleeper[leagueId].rosters[rosterId] = sent;
      return reply({ data: { roster_update_settings: { settings: sent } } });
    }

    const [, id, path, week] = url.match(
      /\/league\/([^/]+)\/(\w+)(?:\/(\d+))?$/,
    )!;
    const league = sleeper[id];
    if (!league) return reply(null, 404);
    if (path === 'winners_bracket') return reply(league.winners);
    if (path === 'losers_bracket') return reply(league.losers);
    if (path === 'matchups') return reply(league.matchups[Number(week)] ?? []);
    return reply(
      Object.entries(league.rosters).map(([roster, settings]) => ({
        roster_id: Number(roster),
        settings,
      })),
    );
  };

  const addLeague = async (name: string) => {
    await prisma.league.create({
      data: {
        year: 2026,
        name,
        sleeperLeagueId: name,
        sleeperDraftId: `draft-${name}`,
        tier: 1,
        isActive: true,
        playoffWeekStart: 15,
      },
    });
    sleeper[name] = {
      winners: decidedThrough(winners2020, 1),
      losers: decidedThrough(losers2020, 1),
      rosters: Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [
          i + 1,
          { wins: i, waiver_budget_used: 40 + i, fpts_decimal: 7 },
        ]),
      ),
      matchups: {},
    };
  };

  const addWeek = async (week: number, kickoff: Date, status = 'complete') => {
    const team = await prisma.nFLTeam.upsert({
      where: { sleeperId: 'SEA' },
      update: {},
      create: {
        sleeperId: 'SEA',
        name: 'Seahawks',
        location: 'Seattle',
        mascot: 'Hawk',
      },
    });
    await prisma.nFLGame.create({
      data: {
        sleeperGameId: `game-${week}`,
        status,
        gameStartTime: kickoff,
        year: 2026,
        week,
        homeTeamId: team.id,
        homeTeamScore: 0,
        awayTeamId: team.id,
        awayTeamScore: 0,
      },
    });
  };
  const setWeekStatus = (week: number, status: string) =>
    prisma.nFLGame.update({
      where: { sleeperGameId: `game-${week}` },
      data: { status },
    });

  /** Both rounds played and their weeks over. */
  const finishRound2 = async (name = 'Admiral') => {
    sleeper[name].winners = decidedThrough(winners2020, 2);
    sleeper[name].losers = decidedThrough(losers2020, 2);
    await setWeekStatus(16, 'complete');
  };

  /** The final scores of both brackets' games in `round`. */
  const roundScores = (round: number) => [
    ...finalPoints(winners2020, round, true),
    ...finalPoints(losers2020, round, false),
  ];

  const written = (league = 'Admiral') =>
    writes
      .filter(write => write.league === league)
      .map(write => write.roster)
      .sort((a, b) => a - b);
  const alertTexts = () => alerts.mock.calls.map(([content]) => content);

  beforeEach(async () => {
    await truncateDB();
    vi.resetAllMocks();
    alerts.mockResolvedValue({ status: 'posted', messages: 1 });
    sleeper = {};
    writes = [];
    answer = () => undefined;
    globalThis.fetch = fakeFetch as never;
    process.env.NODE_ENV = 'production';
    process.env.SLEEPER_AUTH_TOKEN = TOKEN;

    await prisma.season.create({
      data: { year: 2026, isCurrent: true, isOpenForRegistration: false },
    });
    await addLeague('Admiral');
    await addWeek(15, pacific('2026-12-21T17:15'));
    await addWeek(16, pacific('2026-12-28T17:15'), 'pre_game');
    await addWeek(17, pacific('2027-01-04T17:15'), 'pre_game');
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env = { ...realEnv };
  });

  it('locks the four teams round 1 eliminates, and no bye team', async () => {
    const before = structuredClone(sleeper.Admiral.rosters);

    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(written()).toEqual(ROUND_1);
    for (const write of writes) {
      expect(write.sent).toEqual({ ...before[write.roster], locked: 1 });
    }
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain('Admiral');
  });

  it('locks round 1 losers before Sleeper fills the bracket', async () => {
    sleeper.Admiral.winners = decidedThrough(winners2020, 0);
    sleeper.Admiral.losers = decidedThrough(losers2020, 0);
    sleeper.Admiral.matchups[15] = roundScores(1);

    await lockEliminatedTeams({ now: TUESDAY_15 });

    expect(written()).toEqual(ROUND_1);
    expect(alerts).not.toHaveBeenCalledWith(
      expect.stringContaining('undecided'),
    );
  });

  it('locks round 2 losers before Sleeper fills the bracket', async () => {
    sleeper.Admiral.winners = decidedThrough(winners2020, 1);
    sleeper.Admiral.losers = decidedThrough(losers2020, 1);
    sleeper.Admiral.matchups[16] = roundScores(2);
    await setWeekStatus(16, 'complete');

    await lockEliminatedTeams({ now: MONDAY_16 });

    expect(written()).toEqual([...ROUND_1, ...ROUND_2].sort((a, b) => a - b));
  });

  it('locks neither team in a tied game, and alerts once past the deadline', async () => {
    sleeper.Admiral.winners = decidedThrough(winners2020, 0);
    sleeper.Admiral.losers = decidedThrough(losers2020, 0);
    // Winners game 1, 8 v 1, is a tie.
    sleeper.Admiral.matchups[15] = roundScores(1).map(score =>
      score.roster_id === 8 || score.roster_id === 1
        ? { ...score, points: 100 }
        : score,
    );

    await lockEliminatedTeams({ now: MONDAY_15 });
    expect(written()).toEqual([2, 4, 6]);

    await lockEliminatedTeams({ now: TUESDAY_15 });
    expect(written()).toEqual([2, 4, 6]);
    const undecided = alertTexts().filter(text => text.includes('undecided'));
    expect(undecided).toHaveLength(1);
    expect(undecided[0]).toContain('Admiral');
  });

  it("keeps Sleeper's result over the scores when they disagree", async () => {
    sleeper.Admiral.winners = decidedThrough(winners2020, 0);
    sleeper.Admiral.losers = decidedThrough(losers2020, 0);
    // Sleeper has 1 moving on, though 8 outscored 1 in the matchup.
    sleeper.Admiral.winners![0] = { ...winners2020[0], w: 1, l: 8 };
    sleeper.Admiral.matchups[15] = roundScores(1);

    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(written()).toEqual([2, 4, 6, 8]);
  });

  it('adds only the four path-game teams after round 2', async () => {
    await lockEliminatedTeams({ now: MONDAY_15 });
    writes = [];
    await finishRound2();

    await lockEliminatedTeams({ now: MONDAY_16 });

    expect(written()).toEqual(ROUND_2);
  });

  it('picks up round 1 teams an earlier run missed', async () => {
    await finishRound2();

    await lockEliminatedTeams({ now: MONDAY_16 });

    expect(written()).toEqual([...ROUND_1, ...ROUND_2].sort((a, b) => a - b));
  });

  it('locks nobody on a round 3 result', async () => {
    await finishRound2();
    await lockEliminatedTeams({ now: MONDAY_16 });
    writes = [];
    sleeper.Admiral.winners = winners2020;
    sleeper.Admiral.losers = losers2020;

    await lockEliminatedTeams({ now: pacific('2027-01-04T12:00') });
    await setWeekStatus(17, 'complete');
    await lockEliminatedTeams({ now: pacific('2027-01-05T12:00') });

    expect(writes).toEqual([]);
  });

  it('locks nobody on a projected, empty or undecided bracket', async () => {
    sleeper.Admiral.winners = decidedThrough(winners2020, 0);
    sleeper.Admiral.losers = null;

    const report = await lockEliminatedTeams({ now: MONDAY_15 });

    expect(writes).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(alerts).not.toHaveBeenCalled();
  });

  it('ignores results while a game of the week is unfinished', async () => {
    await setWeekStatus(15, 'in_game');

    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(writes).toEqual([]);
  });

  it('does not take a week with no stored games as finished', async () => {
    await prisma.nFLGame.delete({ where: { sleeperGameId: 'game-15' } });

    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(writes).toEqual([]);
  });

  it('alerts once from 9pm Tuesday when the week never finishes', async () => {
    await setWeekStatus(15, 'postponed');
    // Alerted on its own, and must not use up the alert for the week.
    vi.mocked(syncs.syncNflGameWeek).mockRejectedValueOnce(new Error('Down'));
    await lockEliminatedTeams({ now: MONDAY_15 });
    alerts.mockClear();

    await lockEliminatedTeams({ now: pacific('2026-12-22T20:45') });
    expect(alerts).not.toHaveBeenCalled();

    const report = await lockEliminatedTeams({ now: TUESDAY_15 });
    await lockEliminatedTeams({ now: pacific('2026-12-22T21:15') });

    expect(writes).toEqual([]);
    expect(report.errors).toHaveLength(1);
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain('week 15 still has an unfinished game');
  });

  it('refreshes a week whose games should be over before judging it', async () => {
    await setWeekStatus(15, 'in_game');
    vi.mocked(syncs.syncNflGameWeek).mockImplementation(async () => {
      await setWeekStatus(15, 'complete');
      return undefined as never;
    });

    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(written()).toEqual(ROUND_1);
  });

  it('records a team Sleeper already has locked without writing', async () => {
    sleeper.Admiral.rosters[4].locked = 1;

    await lockEliminatedTeams({ now: MONDAY_15 });
    expect(written()).toEqual([1, 2, 6]);
    expect(alertTexts().join()).not.toContain('Roster 4');

    // Recorded, so the commissioner unlocking it sticks.
    sleeper.Admiral.rosters[4].locked = 0;
    await lockEliminatedTeams({ now: TUESDAY_15 });
    expect(written()).toEqual([1, 2, 6]);
  });

  it('leaves a team the commissioner unlocked alone', async () => {
    await lockEliminatedTeams({ now: MONDAY_15 });
    writes = [];
    sleeper.Admiral.rosters[2].locked = 0;

    await lockEliminatedTeams({ now: TUESDAY_15 });

    expect(writes).toEqual([]);
  });

  it('alerts once, and writes nothing, when a locked team is back in contention', async () => {
    await lockEliminatedTeams({ now: MONDAY_15 });
    writes = [];
    alerts.mockClear();
    // A stat correction turns game 1 over: 1 now beats 8.
    sleeper.Admiral.winners![0] = { ...winners2020[0], w: 1, l: 8 };
    sleeper.Admiral.rosters[8].locked = 1;

    await lockEliminatedTeams({ now: TUESDAY_15 });
    await lockEliminatedTeams({ now: TUESDAY_15 });

    expect(writes).toEqual([]);
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain('Roster 1');
    expect(alertTexts()[0]).toContain('back in contention');
  });

  it('retries a failed team, and alerts the same failure once', async () => {
    answer = (_, roster) =>
      roster === 4
        ? { errors: [{ message: `Nope ${TOKEN}`, code: 'bad' }] }
        : undefined;

    const first = await lockEliminatedTeams({ now: MONDAY_15 });
    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(written()).toEqual([1, 2, 4, 4, 6]);
    const failures = alertTexts().filter(text => text.includes('Nope'));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('Roster 4');
    expect(JSON.stringify([first, alertTexts()])).not.toContain(TOKEN);
    expect(first.errors).toHaveLength(1);

    answer = () => undefined;
    const healed = await lockEliminatedTeams({ now: TUESDAY_15 });
    expect(sleeper.Admiral.rosters[4].locked).toBe(1);
    expect(healed.errors).toEqual([]);
  });

  it('does not record a lock Sleeper did not confirm', async () => {
    answer = (_, roster) =>
      roster === 4
        ? { data: { roster_update_settings: { settings: { locked: 0 } } } }
        : undefined;

    const report = await lockEliminatedTeams({ now: MONDAY_15 });

    expect(report.errors).toHaveLength(1);
    expect(await prisma.rosterLock.count()).toBe(3);
  });

  it('says how to replace a token Sleeper rejects', async () => {
    answer = () => ({
      errors: [{ code: 'unauthorized', message: 'Unauthorized' }],
    });

    await lockEliminatedTeams({ now: MONDAY_15 });
    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain('copy the `Authorization` request');
  });

  it('alerts a rejected token once a week, however many teams it fails', async () => {
    await addLeague('Dragon');
    const decided = sleeper.Dragon;
    sleeper.Dragon = { ...decided, winners: null, losers: null };
    answer = () => ({
      errors: [{ code: 'unauthorized', message: 'Unauthorized' }],
    });

    const report = await lockEliminatedTeams({ now: MONDAY_15 });
    // Dragon's results arrive after the token was already alerted.
    sleeper.Dragon = decided;
    await lockEliminatedTeams({ now: MONDAY_15 });

    expect(report.errors).toHaveLength(4);
    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0].match(/rejected the token/g)).toHaveLength(1);
  });

  it('keeps request details out of a failed score refresh', async () => {
    await setWeekStatus(15, 'in_game');
    vi.mocked(syncs.syncNflGameWeek).mockRejectedValue(
      new ClientError(
        { status: 502, headers: { cookie: 'response-detail' } } as never,
        { query: 'request-detail' },
      ),
    );

    const report = await lockEliminatedTeams({ now: MONDAY_15 });

    expect(report.errors[0]).toContain('HTTP 502');
    expect(JSON.stringify([report, alertTexts()])).not.toMatch(
      /request-detail|response-detail/,
    );
  });

  it('carries on past a league Sleeper will not serve', async () => {
    await addLeague('Dragon');
    delete sleeper.Admiral;

    const report = await lockEliminatedTeams({ now: MONDAY_15 });

    expect(written('Dragon')).toEqual(ROUND_1);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toContain('Admiral');
  });

  it('says who was locked on the next run when Discord did not take it', async () => {
    alerts.mockRejectedValueOnce(new Error('Discord is down'));
    await lockEliminatedTeams({ now: MONDAY_15 });

    await lockEliminatedTeams({ now: TUESDAY_15 });
    await lockEliminatedTeams({ now: TUESDAY_15 });

    expect(written()).toEqual(ROUND_1);
    expect(alerts).toHaveBeenCalledTimes(2);
    for (const roster of ROUND_1) {
      expect(alertTexts()[1]).toContain(`Roster ${roster}`);
    }
  });

  it('posts a failure alert again when Discord did not take it', async () => {
    answer = () => ({ errors: [{ message: 'Nope' }] });
    alerts.mockRejectedValueOnce(new Error('Discord is down'));

    const report = await lockEliminatedTeams({ now: MONDAY_15 });
    expect(report.warnings[0]).toContain('Discord is down');

    await lockEliminatedTeams({ now: MONDAY_15 });
    await lockEliminatedTeams({ now: MONDAY_15 });
    expect(alerts).toHaveBeenCalledTimes(2);
  });

  it('alerts once from 9pm Tuesday about leagues with an undecided game', async () => {
    await addLeague('Dragon');
    sleeper.Admiral.winners![1] = {
      ...winners2020[1],
      w: undefined,
      l: undefined,
    };

    await lockEliminatedTeams({ now: pacific('2026-12-22T20:45') });
    expect(alertTexts().join()).not.toContain('undecided');
    alerts.mockClear();

    await lockEliminatedTeams({ now: TUESDAY_15 });
    await lockEliminatedTeams({ now: pacific('2026-12-22T21:15') });

    expect(alertTexts()).toHaveLength(1);
    expect(alertTexts()[0]).toContain('undecided');
    expect(alertTexts()[0]).toContain('Admiral');
    expect(alertTexts()[0]).not.toContain('Dragon');
  });

  it.each([
    ['outside production', { NODE_ENV: 'development' }, 'production'],
    ['without a token', { SLEEPER_AUTH_TOKEN: '' }, 'SLEEPER_AUTH_TOKEN'],
  ])('does nothing %s, and says why', async (_, env, reason) => {
    Object.assign(process.env, env);

    const report = await lockEliminatedTeams({ now: MONDAY_15 });

    expect(report.message).toContain(reason);
    expect(writes).toEqual([]);
    expect(await prisma.rosterLock.count()).toBe(0);
  });

  it('waits for Monday evening on schedule, but not when run by hand', async () => {
    const monday = pacific('2026-12-28T10:00');

    await lockEliminatedTeams({ now: monday, scheduled: true });
    expect(writes).toEqual([]);

    await lockEliminatedTeams({ now: monday });
    expect(written()).toEqual(ROUND_1);
  });

  it('calls Sleeper for nothing outside the playoffs', async () => {
    const fetchSpy = vi.fn(fakeFetch);
    globalThis.fetch = fetchSpy as never;

    await setWeekStatus(15, 'pre_game');
    await lockEliminatedTeams({ now: pacific('2026-12-14T21:00') });
    await lockEliminatedTeams({ now: pacific('2027-03-02T21:00') });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(syncs.syncNflGameWeek).not.toHaveBeenCalled();
  });
});
