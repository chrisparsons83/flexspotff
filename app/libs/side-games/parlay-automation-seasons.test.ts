/**
 * The weekly automation run through whole postseasons against the test
 * database, with nothing about the launch rules mocked: only the 2026 season's
 * playoffs are played.
 *
 * A season's playoffs fall in the calendar year after it, so the 2026 ones are
 * played in January and February 2027. The automation goes by the season, and
 * these runs use the real dates to prove it never goes by the calendar.
 */
import { syncSideGameWeeks } from './sync.server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import {
  POSTSEASON_2025,
  type RecordedRound,
} from '~/libs/parlay/__fixtures__/postseason-2025';
import {
  scoresAt,
  stubPostseasonFetch,
} from '~/libs/parlay/__fixtures__/postseason-board';
import { createNflTeams } from '~/models/nflteam.server';
import { graphQLClient } from '~/services/sleeperGraphql.server';
import { truncateDB } from '~/utils/vitest';

/** Every run of a six-week postseason goes through the test database. */
const SLOW = 120_000;
const HOUR = 60 * 60 * 1000;
const WEEK = 7 * 24 * HOUR;

const realFetch = globalThis.fetch;
const realSpreadsApiKey = process.env.SPREADS_API_KEY;

/** The recorded 2025 postseason, played some weeks later. */
const postseasonLater = (weeks: number): RecordedRound[] =>
  POSTSEASON_2025.map(round => ({
    ...round,
    scores: round.scores.map(game => ({
      ...game,
      metadata: {
        ...game.metadata,
        date_time: new Date(
          new Date(game.metadata.date_time).getTime() + weeks * WEEK,
        ).toISOString(),
      },
    })),
  }));

const kickoffs = (round: RecordedRound) =>
  round.scores
    .filter(game => game.status === 'complete')
    .map(game => new Date(game.metadata.date_time).getTime());

/**
 * Runs the automation every six hours, as the scheduler does, from the end of
 * one season's regular season until well after its Super Bowl.
 */
async function runPostseason(year: number, weeksLater: number) {
  await prisma.season.create({
    data: { year, isCurrent: true, isOpenForRegistration: false },
  });
  const rounds = postseasonLater(weeksLater);
  const teams = await prisma.nFLTeam.findMany();
  const teamNames = new Map(teams.map(team => [team.sleeperId, team.name]));

  // Week 18 ends the Sunday before the Wild Card.
  const wildCard = Math.min(...kickoffs(rounds[0]));
  const weekEighteen = new Date(wildCard - 6 * 24 * HOUR);
  await prisma.nFLGame.create({
    data: {
      sleeperGameId: `${year}-week-18`,
      status: 'complete',
      gameStartTime: weekEighteen,
      year,
      week: 18,
      homeTeamId: teams[0].id,
      awayTeamId: teams[1].id,
      homeTeamScore: 13,
      awayTeamScore: 3,
    },
  });

  // Sleeper sets a round's matchups once the round before it is over.
  const asked: { seasonYear: string; type: string }[] = [];
  vi.spyOn(graphQLClient, 'request').mockImplementation((async (
    query: string,
  ) => {
    const type = /season_type: "(\w+)"/.exec(query)![1];
    const seasonYear = /season: "(\d+)"/.exec(query)![1];
    const sleeperWeek = Number(/week: (\d+)/.exec(query)![1]);
    asked.push({ seasonYear, type });
    const index = rounds.findIndex(round => round.sleeperWeek === sleeperWeek);
    const isSet =
      index === 0 ||
      (index > 0 && Math.max(...kickoffs(rounds[index - 1])) <= Date.now());
    return type === 'post' && isSet
      ? scoresAt(rounds[index], new Date())
      : { scores: [] };
  }) as never);
  const oddsApi = stubPostseasonFetch(rounds, year, abbreviation =>
    teamNames.get(abbreviation),
  );

  const opened: { week: number; at: Date }[] = [];
  const scored: number[] = [];
  const errors: string[] = [];
  const end = Math.max(...kickoffs(rounds[3])) + WEEK;
  for (
    let time = weekEighteen.getTime() + 6 * HOUR;
    time <= end;
    time += 6 * HOUR
  ) {
    const now = new Date(time);
    vi.setSystemTime(now);
    const report = await syncSideGameWeeks(now);
    errors.push(...report.errors);
    opened.push(...report.opened.map(({ week }) => ({ week, at: now })));
    scored.push(...report.scored.map(({ week }) => week));
  }

  return { rounds, opened, scored, errors, asked, oddsApi };
}

beforeEach(async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date'] });
  process.env.SPREADS_API_KEY = 'test-key';
  await truncateDB();
  await createNflTeams();
}, SLOW);

afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  if (realSpreadsApiKey === undefined) delete process.env.SPREADS_API_KEY;
  else process.env.SPREADS_API_KEY = realSpreadsApiKey;
});

describe('the Parlay Challenge automation through the playoffs', () => {
  it(
    'opens and scores every 2026 round, played in January and February 2027',
    async () => {
      // 53 weeks after the recording: the Wild Card starts 16 January 2027.
      const { rounds, opened, scored, errors, asked, oddsApi } =
        await runPostseason(2026, 53);

      expect(errors).toEqual([]);
      expect(opened.map(({ week }) => week)).toEqual([19, 20, 21, 22]);
      expect(scored).toEqual([19, 20, 21, 22]);
      opened.forEach(({ at }, index) => {
        expect(at.getUTCFullYear()).toBe(2027);
        expect(at.getTime()).toBeLessThan(Math.min(...kickoffs(rounds[index])));
      });

      // The weeks and games are stored under the season, not the calendar.
      const weeks = await prisma.parlayWeek.findMany({
        orderBy: { weekNumber: 'asc' },
      });
      expect(
        weeks.map(week => [
          week.year,
          week.weekNumber,
          week.isOpen,
          week.isWeekScored,
        ]),
      ).toEqual([19, 20, 21, 22].map(week => [2026, week, true, true]));
      expect(new Set(asked.map(({ seasonYear }) => seasonYear))).toEqual(
        new Set(['2026']),
      );
      // Each round's board is fetched once: events, game lines and each
      // game's props.
      expect(oddsApi.oddsApiCalls()).toHaveLength(4 * 2 + (6 + 4 + 2 + 1));
    },
    SLOW,
  );

  // The season, weeks after the recording, and the year its playoffs fall in.
  for (const [year, weeksLater, playedIn] of [
    [2025, 0, 2026],
    [2027, 105, 2028],
    [2028, 157, 2029],
  ]) {
    it(
      `leaves the ${year} playoffs alone`,
      async () => {
        const { rounds, opened, scored, errors, asked, oddsApi } =
          await runPostseason(year, weeksLater);

        expect(
          new Date(Math.min(...kickoffs(rounds[0]))).getUTCFullYear(),
        ).toBe(playedIn);
        expect({ opened, scored, errors }).toEqual({
          opened: [],
          scored: [],
          errors: [],
        });
        expect(await prisma.parlayWeek.count()).toBe(0);
        // Neither Sleeper nor The Odds API is asked about a round.
        expect(asked.filter(({ type }) => type === 'post')).toEqual([]);
        expect(oddsApi.oddsApiCalls()).toEqual([]);
      },
      SLOW,
    );
  }
});
