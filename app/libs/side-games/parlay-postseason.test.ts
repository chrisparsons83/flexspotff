/**
 * The 2025 postseason, replayed. Every round runs the way an admin and the
 * members would run it in January: the admin creates the week, fetches its
 * lines (Sleeper's schedule, then a made-up DraftKings board) and opens it;
 * members save parlays through the entry page; the admin scores it once
 * Sleeper's games are final. Sleeper answers from a recording of the real
 * postseason, so each bet settles on what really happened.
 *
 * Runs against the test database, one round after another: each test picks
 * up where the one before left off, as the weeks of a season do.
 */
import { action as adminAction } from '../../routes/admin.parlay-challenge._index';
import { action as entryAction } from '../../routes/games.parlay-challenge.entries.$id';
import { loader as weekLoader } from '../../routes/games.parlay-challenge.standings.$year.$week';
import type { User } from '@prisma/client';
import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import {
  POSTSEASON_2025,
  type RecordedRound,
} from '~/libs/parlay/__fixtures__/postseason-2025';
import {
  inactivePlayer,
  stubPostseasonFetch,
  scoresAt,
} from '~/libs/parlay/__fixtures__/postseason-board';
import { americanToDecimal } from '~/libs/parlay/odds';
import {
  currentParlayPhase,
  parlayLeaderboard,
} from '~/libs/parlay/standings.server';
import { getCurrentNflWeek } from '~/models/nflgame.server';
import { createNflTeams } from '~/models/nflteam.server';
import * as auth from '~/services/auth.server';
import { graphQLClient } from '~/services/sleeperGraphql.server';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/services/auth.server', () => ({
  requireAdmin: vi.fn(),
  requireUser: vi.fn(),
}));

/**
 * The season the recorded games are stored under: the game's first, since no
 * week can be created before launch. Their dates stay as they were played.
 */
const YEAR = 2026;
/**
 * Each round drives a dozen requests through the test database. A hook that
 * timed out would keep running beside the next test file, so allow plenty.
 */
const SLOW = 120_000;
const [WILD_CARD, DIVISIONAL, CONFERENCE, SUPER_BOWL] = POSTSEASON_2025;

const realFetch = globalThis.fetch;
const realSpreadsApiKey = process.env.SPREADS_API_KEY;

let teamNames = new Map<string, string>();
let oddsApi: ReturnType<typeof stubPostseasonFetch>;
const users: Record<'admin' | 'chalk' | 'longshot' | 'stacker', User> =
  {} as never;
let signedIn: User;

// --- Driving the app ---------------------------------------------------------

const setNow = (iso: string | Date) => vi.setSystemTime(new Date(iso));
const kickoffs = (round: RecordedRound) =>
  round.scores
    .filter(game => game.status === 'complete')
    .map(game => new Date(game.metadata.date_time).getTime());
const hours = (n: number) => n * 60 * 60 * 1000;

const form = (fields: [string, string][]) => {
  const body = new FormData();
  for (const [key, value] of fields) body.append(key, value);
  return body;
};

const messageOf = async (response: Response) =>
  ((await response.json()) as { message: string }).message;

async function admin(fields: Record<string, string>) {
  signedIn = users.admin;
  return messageOf(
    await adminAction({
      request: new Request('http://test/admin/parlay-challenge', {
        method: 'POST',
        body: form(Object.entries(fields)),
      }),
      params: {},
      context: {},
    } as ActionFunctionArgs),
  );
}

const weekFields = (round: RecordedRound) => ({
  year: String(YEAR),
  weekNumber: String(round.week),
});

async function week(round: RecordedRound) {
  return must(
    await prisma.parlayWeek.findUnique({
      where: { parlayYearAndWeek: { year: YEAR, weekNumber: round.week } },
    }),
  );
}

/** A bet on the board, found as a member would find it. */
type Bet = {
  game: string;
  market: string;
  selection: string;
  player?: string;
};
const ml = (game: string, team: string): Bet => ({
  game,
  market: 'h2h',
  selection: team,
});
const spread = (game: string, team: string): Bet => ({
  game,
  market: 'spreads',
  selection: team,
});
const total = (game: string, side: 'Over' | 'Under'): Bet => ({
  game,
  market: 'totals',
  selection: side,
});
const prop = (
  game: string,
  market: string,
  player: string,
  selection = 'Yes',
): Bet => ({ game, market, selection, player });

async function lineFor(round: RecordedRound, bet: Bet) {
  const [away, home] = bet.game.split('@');
  const game = must(
    await prisma.nFLGame.findFirst({
      where: {
        year: YEAR,
        week: round.week,
        awayTeam: { sleeperId: away },
        homeTeam: { sleeperId: home },
      },
    }),
  );
  const line = await prisma.parlayLine.findFirst({
    where: {
      parlayWeek: { year: YEAR, weekNumber: round.week },
      nflGameId: game.id,
      market: bet.market,
      selection: teamNames.get(bet.selection) ?? bet.selection,
      // As The Odds API spells it.
      playerName: bet.player ? bet.player.replace(/\.$/, '') : null,
      isWithdrawn: false,
    },
  });
  if (!line) throw new Error(`No line on the board for ${JSON.stringify(bet)}`);
  return line;
}

/** Saves a parlay through the entry page, as the member's browser would. */
async function save(
  member: keyof typeof users,
  round: RecordedRound,
  slot: number,
  bets: Bet[],
) {
  signedIn = users[member];
  const lines = await Promise.all(bets.map(bet => lineFor(round, bet)));
  const response = await entryAction({
    request: new Request('http://test/entry', {
      method: 'POST',
      body: form([
        ['slot', String(slot)],
        ...lines.map(line => ['lineId', line.id] as [string, string]),
      ]),
    }),
    params: { id: (await week(round)).id },
    context: {},
  } as unknown as ActionFunctionArgs);
  return messageOf(response);
}

/** Creates, fills and opens a round's week, two days before it starts. */
async function openRound(round: RecordedRound) {
  setNow(new Date(Math.min(...kickoffs(round)) - hours(48)));
  expect(
    await admin({
      _action: 'createNewWeek',
      newWeekNumber: String(round.week),
    }),
  ).toBe(`${round.name} has been created`);
  const fetched = await admin({
    _action: 'updateLines',
    ...weekFields(round),
  });
  expect(fetched).toMatch(/^\d+ lines added, 0 withdrawn/);
  expect(await admin({ _action: 'publishWeek', ...weekFields(round) })).toBe(
    'Week has been published',
  );
}

/** Scores a round once its last game has finished. */
async function scoreRound(round: RecordedRound) {
  setNow(new Date(Math.max(...kickoffs(round)) + hours(5)));
  return admin({ _action: 'scoreWeek', ...weekFields(round) });
}

/** Each saved parlay's result, as "member#slot". */
async function results(round: RecordedRound) {
  const parlays = await prisma.parlay.findMany({
    where: { parlayWeek: { year: YEAR, weekNumber: round.week } },
    include: { user: true },
  });
  return Object.fromEntries(
    parlays.map(parlay => [
      `${parlay.user.handle}#${parlay.slot}`,
      parlay.result,
    ]),
  );
}

async function parlayOf(
  member: keyof typeof users,
  round: RecordedRound,
  slot: number,
) {
  return must(
    await prisma.parlay.findFirst({
      where: {
        userId: users[member].id,
        slot,
        parlayWeek: { year: YEAR, weekNumber: round.week },
      },
    }),
  );
}

function must<T>(found: T | null): T {
  if (found === null) throw new Error('Expected a row in the test database');
  return found;
}

const decimal = (...prices: number[]) =>
  prices.reduce((product, price) => product * americanToDecimal(price), 1);

// --- The season --------------------------------------------------------------

beforeAll(async () => {
  // Another file in this process may have left the clock mocked.
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date'] });
  process.env.SPREADS_API_KEY = 'test-key';
  await truncateDB();

  await prisma.season.create({
    data: { year: YEAR, isCurrent: true, isOpenForRegistration: false },
  });
  await createNflTeams();
  const teams = await prisma.nFLTeam.findMany();
  teamNames = new Map(teams.map(team => [team.sleeperId, team.name]));
  const teamId = new Map(teams.map(team => [team.sleeperId, team.id]));

  // Every recorded player, on his team that postseason, plus a backup on
  // each home team who never plays.
  const players = new Map(
    POSTSEASON_2025.flatMap(round => [
      ...round.players.map(player => [player.sleeperId, player] as const),
      ...round.scores.map(game => {
        const backup = inactivePlayer(game.metadata.home_team);
        return [backup.sleeperId, backup] as const;
      }),
    ]),
  );
  await prisma.player.createMany({
    data: [...players.values()]
      .filter(player => teamId.has(player.team))
      .map(player => ({
        sleeperId: player.sleeperId,
        position: player.position,
        firstName: player.firstName,
        lastName: player.lastName,
        fullName: player.fullName,
        nflTeam: player.team,
        currentNFLTeamId: teamId.get(player.team)!,
      })),
  });

  for (const handle of ['admin', 'chalk', 'longshot', 'stacker'] as const) {
    users[handle] = await prisma.user.create({
      data: {
        discordId: `discord-${handle}`,
        handle,
        discordName: handle[0].toUpperCase() + handle.slice(1),
        discordAvatar: '',
        discordRoles: [],
      },
    });
  }
  vi.mocked(auth.requireAdmin).mockImplementation(
    async () => signedIn as never,
  );
  vi.mocked(auth.requireUser).mockImplementation(async () => signedIn as never);

  // Week 18 of the regular season, already played, with one long hit that
  // belongs on the regular season board only.
  const weekEighteen = await prisma.nFLGame.create({
    data: {
      sleeperGameId: '2025-week-18',
      status: 'complete',
      gameStartTime: new Date('2026-01-04T21:25:00Z'),
      year: YEAR,
      week: 18,
      homeTeamId: teamId.get('SEA')!,
      awayTeamId: teamId.get('SF')!,
      homeTeamScore: 13,
      awayTeamScore: 3,
    },
  });
  const regularWeek = await prisma.parlayWeek.create({
    data: { year: YEAR, weekNumber: 18, isOpen: true, isWeekScored: true },
  });
  const regularLines = await Promise.all(
    ['Over', 'Under', 'Yes'].map(selection =>
      prisma.parlayLine.create({
        data: {
          parlayWeekId: regularWeek.id,
          nflGameId: weekEighteen.id,
          oddsApiEventId: 'evt-week-18',
          bookmaker: 'draftkings',
          market: 'totals',
          selection,
          priceAmerican: -110,
          group: `week-18:${selection}`,
          groupLabel: 'Total',
          label: selection,
          result: 'WON',
        },
      }),
    ),
  );
  await prisma.parlay.create({
    data: {
      userId: users.stacker.id,
      parlayWeekId: regularWeek.id,
      slot: 1,
      decimalOdds: 40,
      locksAt: weekEighteen.gameStartTime,
      result: 'WON',
      gradedAt: new Date('2026-01-05'),
      legs: { create: regularLines.map(line => ({ lineId: line.id })) },
    },
  });

  // Sleeper's schedule as it stood at the (fake) time of asking.
  vi.spyOn(graphQLClient, 'request').mockImplementation((async (
    query: string,
  ) => {
    const type = /season_type: "(\w+)"/.exec(query)?.[1];
    const sleeperWeek = Number(/week: (\d+)/.exec(query)?.[1]);
    const round = POSTSEASON_2025.find(
      round => type === 'post' && round.sleeperWeek === sleeperWeek,
    );
    return round ? scoresAt(round, new Date()) : { scores: [] };
  }) as never);
  oddsApi = stubPostseasonFetch(POSTSEASON_2025, YEAR, abbreviation =>
    teamNames.get(abbreviation),
  );
}, SLOW);

afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  if (realSpreadsApiKey === undefined) delete process.env.SPREADS_API_KEY;
  else process.env.SPREADS_API_KEY = realSpreadsApiKey;
});

describe('the 2025 postseason, replayed', () => {
  it(
    'Wild Card: six games, with a push, a void and a parlay saved late',
    async () => {
      await openRound(WILD_CARD);
      const board = await week(WILD_CARD);
      // Six games: Sleeper's "HOU @ TBD" placeholder never reaches the board.
      expect(
        await prisma.nFLGame.count({ where: { year: YEAR, week: 19 } }),
      ).toBe(6);
      expect(
        await prisma.parlayLine.groupBy({
          by: ['nflGameId'],
          where: { parlayWeekId: board.id },
        }),
      ).toHaveLength(6);

      const wc = WILD_CARD;
      expect(
        await save('chalk', wc, 1, [
          ml('LAR@CAR', 'LAR'),
          ml('GB@CHI', 'CHI'),
          ml('LAC@NE', 'NE'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('chalk', wc, 2, [
          ml('HOU@PIT', 'HOU'),
          ml('SF@PHI', 'SF'),
          ml('BUF@JAX', 'BUF'),
        ]),
      ).toBe('Parlay 2 has been saved.');
      expect(
        await save('chalk', wc, 3, [
          ml('BUF@JAX', 'JAX'),
          ml('LAR@CAR', 'LAR'),
          ml('GB@CHI', 'CHI'),
        ]),
      ).toBe('Parlay 3 has been saved.');

      // A same-game stack on the Rams: Puka Nacua scores first, Stafford
      // throws for 250, and the game goes over.
      expect(
        await save('stacker', wc, 1, [
          prop('LAR@CAR', 'player_1st_td', 'Puka Nacua'),
          prop('LAR@CAR', 'player_pass_yds', 'Matthew Stafford', 'Over'),
          total('LAR@CAR', 'Over'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('stacker', wc, 2, [
          total('LAC@NE', 'Under'),
          ml('LAC@NE', 'NE'),
          prop('LAC@NE', 'player_anytime_td', 'Hunter Henry'),
        ]),
      ).toBe('Parlay 2 has been saved.');

      // Sheldon Rankins had 1.5 sacks: over 1.5 pushes and drops out.
      expect(
        await save('longshot', wc, 1, [
          prop('HOU@PIT', 'player_sacks', 'Sheldon Rankins', 'Over'),
          ml('HOU@PIT', 'HOU'),
          prop('HOU@PIT', 'player_1st_td', 'Christian Kirk'),
          total('HOU@PIT', 'Under'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      // The backup never plays, so his leg is void.
      expect(
        await save('longshot', wc, 2, [
          prop(
            'LAR@CAR',
            'player_reception_yds',
            'Inactive Backup CAR',
            'Over',
          ),
          spread('BUF@JAX', 'BUF'),
          spread('SF@PHI', 'SF'),
          total('GB@CHI', 'Over'),
        ]),
      ).toBe('Parlay 2 has been saved.');

      // The rules a member runs into.
      expect(
        await save('stacker', wc, 3, [
          ml('LAR@CAR', 'LAR'),
          ml('GB@CHI', 'CHI'),
        ]),
      ).toBe('Add at least 3 legs.');
      expect(
        await save('stacker', wc, 3, [
          ml('LAR@CAR', 'LAR'),
          spread('LAR@CAR', 'CAR'),
          ml('GB@CHI', 'CHI'),
        ]),
      ).toBe(
        'Those legs cannot both win: one team giving points and the other team winning outright.',
      );

      // Sunday afternoon: Saturday's games and Sunday's early game are under way.
      setNow('2026-01-11T19:00:00Z');
      expect(
        await save('chalk', wc, 1, [
          ml('SF@PHI', 'SF'),
          ml('LAC@NE', 'NE'),
          ml('HOU@PIT', 'HOU'),
        ]),
      ).toBe('Parlay 1 locked at its first kickoff.');
      expect(
        await save('longshot', wc, 3, [
          ml('BUF@JAX', 'BUF'),
          ml('SF@PHI', 'PHI'),
          ml('HOU@PIT', 'HOU'),
        ]),
      ).toBe(
        'A game on this parlay has kicked off. Take that leg off to save.',
      );

      // Others see only the parlays that have locked.
      const page = await (
        await weekLoader({
          params: { year: String(YEAR), week: '19' },
        } as unknown as LoaderFunctionArgs)
      ).json();
      expect(page.hidden).toBe(2);
      expect(
        page.parlays
          .map(
            (parlay: { member: string; slot: number }) =>
              `${parlay.member}, Parlay ${parlay.slot}`,
          )
          .sort(),
      ).toEqual([
        'Chalk, Parlay 1',
        'Chalk, Parlay 2',
        'Chalk, Parlay 3',
        'Longshot, Parlay 2',
        'Stacker, Parlay 1',
      ]);

      // Still time for a parlay on the games to come.
      expect(
        await save('longshot', wc, 3, [
          ml('SF@PHI', 'PHI'),
          total('LAC@NE', 'Under'),
          ml('HOU@PIT', 'HOU'),
        ]),
      ).toBe('Parlay 3 has been saved.');

      // Scoring waits for Monday night's game.
      setNow('2026-01-12T12:00:00Z');
      expect(await admin({ _action: 'scoreWeek', ...weekFields(wc) })).toBe(
        'Not all games have been completed, scoring cannot proceed',
      );

      expect(await scoreRound(wc)).toBe(
        'Week has been scored: 6 of 8 parlays hit',
      );
      expect(await results(wc)).toEqual({
        'chalk#1': 'WON',
        'chalk#2': 'WON',
        'chalk#3': 'LOST',
        'stacker#1': 'WON',
        'stacker#2': 'WON',
        'longshot#1': 'WON',
        'longshot#2': 'WON',
        'longshot#3': 'LOST',
      });

      const rankins = await lineFor(
        wc,
        prop('HOU@PIT', 'player_sacks', 'Sheldon Rankins', 'Over'),
      );
      expect(rankins.result).toBe('PUSH');
      const backup = await lineFor(
        wc,
        prop('LAR@CAR', 'player_reception_yds', 'Inactive Backup CAR', 'Over'),
      );
      expect(backup.result).toBe('VOID');

      // Three favourites in three games: the plain product.
      expect((await parlayOf('chalk', wc, 1)).decimalOdds).toBeCloseTo(
        decimal(150, -180, -180),
        6,
      );
      // The void leg drops out; the other three pay.
      expect((await parlayOf('longshot', wc, 2)).decimalOdds).toBeCloseTo(
        decimal(-110, -110, -110),
        6,
      );
      // The push drops out too. What is left is one game, priced together:
      // a touchdown scorer and the under pull against each other, so it pays
      // more than three unrelated bets would.
      const longshot = await parlayOf('longshot', wc, 1);
      expect(longshot.decimalOdds).toBeGreaterThan(decimal(150, 650, -110));
      // Legs from one game pay less than if they were unrelated.
      const stack = await parlayOf('stacker', wc, 1);
      expect(stack.decimalOdds).toBeLessThan(decimal(650, -115, -110));
      expect(stack.decimalOdds).toBeGreaterThan(decimal(-115, -110));
    },
    SLOW,
  );

  it(
    'Divisional: a push on Denver by three, and a kick return touchdown',
    async () => {
      await openRound(DIVISIONAL);
      const dv = DIVISIONAL;

      expect(
        await save('chalk', dv, 1, [
          ml('LAR@CHI', 'LAR'),
          ml('BUF@DEN', 'DEN'),
          ml('HOU@NE', 'NE'),
          ml('SF@SEA', 'SEA'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      // Denver won 33-30: Denver -3 pushes.
      expect(
        await save('chalk', dv, 2, [
          spread('BUF@DEN', 'DEN'),
          spread('HOU@NE', 'NE'),
          spread('SF@SEA', 'SEA'),
        ]),
      ).toBe('Parlay 2 has been saved.');
      expect(
        await save('longshot', dv, 1, [
          prop('BUF@DEN', 'player_1st_td', 'Mecole Hardman Jr.'),
          total('BUF@DEN', 'Over'),
          prop('SF@SEA', 'player_1st_td', 'Rashid Shaheed'),
          ml('SF@SEA', 'SEA'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      // Shaheed's touchdown was a kick return, which Sleeper files apart.
      expect(
        await save('longshot', dv, 2, [
          prop('SF@SEA', 'player_anytime_td', 'Rashid Shaheed'),
          spread('SF@SEA', 'SEA'),
          total('HOU@NE', 'Under'),
        ]),
      ).toBe('Parlay 2 has been saved.');
      expect(
        await save('stacker', dv, 1, [
          prop('BUF@DEN', 'player_pass_yds', 'Josh Allen', 'Over'),
          prop('BUF@DEN', 'player_pass_yds', 'Bo Nix', 'Over'),
          total('BUF@DEN', 'Over'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('stacker', dv, 2, [
          ml('HOU@NE', 'HOU'),
          ml('LAR@CHI', 'LAR'),
          total('SF@SEA', 'Over'),
        ]),
      ).toBe('Parlay 2 has been saved.');

      expect(await scoreRound(dv)).toBe(
        'Week has been scored: 5 of 6 parlays hit',
      );
      expect(await results(dv)).toEqual({
        'chalk#1': 'WON',
        'chalk#2': 'WON',
        'longshot#1': 'WON',
        'longshot#2': 'WON',
        'stacker#1': 'WON',
        'stacker#2': 'LOST',
      });
      expect((await lineFor(dv, spread('BUF@DEN', 'DEN'))).result).toBe('PUSH');
      // Nobody took Buffalo +3, and only picked lines are settled.
      expect((await lineFor(dv, spread('BUF@DEN', 'BUF'))).result).toBe(
        'PENDING',
      );
      expect(
        (
          await lineFor(
            dv,
            prop('SF@SEA', 'player_anytime_td', 'Rashid Shaheed'),
          )
        ).result,
      ).toBe('WON');
      // Paid on the two spreads left.
      expect((await parlayOf('chalk', dv, 2)).decimalOdds).toBeCloseTo(
        decimal(-110, -110),
        6,
      );
    },
    SLOW,
  );

  it(
    'Conference: two games, and a quarterback who did not get there',
    async () => {
      await openRound(CONFERENCE);
      const cf = CONFERENCE;

      expect(
        await save('chalk', cf, 1, [
          ml('NE@DEN', 'NE'),
          ml('LAR@SEA', 'SEA'),
          total('NE@DEN', 'Under'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('longshot', cf, 1, [
          prop('LAR@SEA', 'player_pass_yds', 'Matthew Stafford', 'Over'),
          prop('LAR@SEA', 'player_pass_yds', 'Sam Darnold', 'Over'),
          total('LAR@SEA', 'Over'),
          prop('LAR@SEA', 'player_1st_td', 'Kenneth Walker III'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      // Drake Maye threw for 86 yards in the snow.
      expect(
        await save('stacker', cf, 1, [
          prop('NE@DEN', 'player_pass_yds', 'Drake Maye', 'Over'),
          ml('NE@DEN', 'NE'),
          total('NE@DEN', 'Under'),
        ]),
      ).toBe('Parlay 1 has been saved.');

      expect(await scoreRound(cf)).toBe(
        'Week has been scored: 2 of 3 parlays hit',
      );
      expect(await results(cf)).toEqual({
        'chalk#1': 'WON',
        'longshot#1': 'WON',
        'stacker#1': 'LOST',
      });
    },
    SLOW,
  );

  it(
    'Super Bowl: one game, one parlay each',
    async () => {
      await openRound(SUPER_BOWL);
      const sb = SUPER_BOWL;

      expect(
        await save('chalk', sb, 1, [
          ml('SEA@NE', 'SEA'),
          total('SEA@NE', 'Under'),
          prop('SEA@NE', 'player_pass_yds', 'Sam Darnold', 'Under'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('longshot', sb, 1, [
          prop('SEA@NE', 'player_1st_td', 'AJ Barner'),
          spread('SEA@NE', 'SEA'),
          prop('SEA@NE', 'player_sacks', 'Derick Hall', 'Over'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      expect(
        await save('stacker', sb, 1, [
          ml('SEA@NE', 'NE'),
          total('SEA@NE', 'Over'),
          prop('SEA@NE', 'player_pass_yds', 'Drake Maye', 'Over'),
        ]),
      ).toBe('Parlay 1 has been saved.');
      // No second parlay in Super Bowl week.
      expect(
        await save('stacker', sb, 2, [
          ml('SEA@NE', 'SEA'),
          total('SEA@NE', 'Under'),
          prop('SEA@NE', 'player_1st_td', 'AJ Barner'),
        ]),
      ).toBe('Form has not been formed correctly');

      expect(await scoreRound(sb)).toBe(
        'Week has been scored: 2 of 3 parlays hit',
      );
      expect(await results(sb)).toEqual({
        'chalk#1': 'WON',
        'longshot#1': 'WON',
        'stacker#1': 'LOST',
      });
      // Derick Hall's two sacks clear 1.5.
      expect(
        (
          await lineFor(
            sb,
            prop('SEA@NE', 'player_sacks', 'Derick Hall', 'Over'),
          )
        ).result,
      ).toBe('WON');
    },
    SLOW,
  );

  it(
    'ranks every playoff hit on its own board, apart from the regular season',
    async () => {
      const playoffs = await parlayLeaderboard(YEAR, 'playoffs');
      const hits = await prisma.parlay.findMany({
        where: {
          result: 'WON',
          parlayWeek: { year: YEAR, weekNumber: { gte: 19 } },
        },
      });

      // Every hit is a row: 6 + 5 + 2 + 2.
      expect(playoffs).toHaveLength(15);
      expect(playoffs.map(row => row.parlayId).sort()).toEqual(
        hits.map(hit => hit.id).sort(),
      );
      // Longest first, at the odds members see; the top hit is the longest
      // there was.
      const odds = playoffs.map(row => row.americanOdds);
      expect(odds).toEqual([...odds].sort((a, b) => b - a));
      expect(playoffs[0].decimalOdds).toBe(
        Math.max(...hits.map(hit => hit.decimalOdds)),
      );
      expect(playoffs[0].rank).toBe(1);
      // A member holds as many places as they had hits.
      expect(playoffs.filter(row => row.member === 'Chalk')).toHaveLength(6);
      expect(playoffs.filter(row => row.member === 'Longshot')).toHaveLength(6);
      expect(playoffs.filter(row => row.member === 'Stacker')).toHaveLength(3);
      // Named by round.
      expect(new Set(playoffs.map(row => row.week))).toEqual(
        new Set(['Wild Card', 'Divisional', 'Conference', 'Super Bowl']),
      );

      // The regular season keeps its own board, untouched by the playoffs.
      const regular = await parlayLeaderboard(YEAR, 'regular');
      expect(
        regular.map(row => [row.member, row.week, row.decimalOdds]),
      ).toEqual([['Stacker', 'Week 18', 40]]);
      expect(await currentParlayPhase(YEAR)).toBe('playoffs');
    },
    SLOW,
  );

  it(
    'leaves the other games on the regular season, and spent credits only to open',
    async () => {
      // The postseason is stored as weeks 19 to 22...
      const stored = await prisma.nFLGame.groupBy({
        by: ['week'],
        where: { year: YEAR, week: { gt: 18 } },
        _count: { id: true },
        orderBy: { week: 'asc' },
      });
      expect(stored.map(week => [week.week, week._count.id])).toEqual([
        [19, 6],
        [20, 4],
        [21, 2],
        [22, 1],
      ]);
      // ...and every other game still reads week 18 as the season's last.
      expect(
        await getCurrentNflWeek(YEAR, new Date('2026-02-01T00:00:00Z')),
      ).toBe(18);

      // One fetch per round, when it opened: events, game lines and props
      // for each game. Scoring asked The Odds API for nothing.
      const props = oddsApi
        .oddsApiCalls()
        .filter(url => /\/events\/\w+\/odds$/.test(url.pathname));
      expect(props).toHaveLength(6 + 4 + 2 + 1);
      expect(oddsApi.oddsApiCalls()).toHaveLength(props.length + 4 * 2);
    },
    SLOW,
  );
});
