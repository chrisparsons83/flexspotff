import { action, loader } from './games.parlay-challenge.entries.$id';
import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WEEK6_NFL_GAMES } from '~/libs/parlay/__fixtures__/week6';
import * as parlayModel from '~/models/parlay.server';
import * as parlayLineModel from '~/models/parlayline.server';
import * as parlayWeekModel from '~/models/parlayweek.server';
import * as auth from '~/services/auth.server';

vi.mock('~/services/auth.server', () => ({
  authenticator: {
    isAuthenticated: vi.fn(),
  },
}));
vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayline.server');
vi.mock('~/models/parlayweek.server');
vi.mock('~/db.server', () => ({
  prisma: {},
}));

const member = { id: 'user-1', discordName: 'Member' };
const [thursday, sunday, , monday] = WEEK6_NFL_GAMES;

const openWeek = {
  id: 'parlay-week-6',
  createdAt: new Date('2026-10-06'),
  updatedAt: new Date('2026-10-06'),
  year: 2026,
  weekNumber: 6,
  isOpen: true,
  isWeekScored: false,
  autoManaged: false,
  openAlertedAt: null,
  scoreAlertedAt: null,
  openAttempts: 0,
  bracketAlertedAt: null,
  linesFetchedAt: new Date('2026-10-06'),
};

const line = (
  id: string,
  game: typeof thursday,
  over: Record<string, unknown> = {},
) => ({
  id,
  createdAt: new Date('2026-10-06'),
  parlayWeekId: openWeek.id,
  nflGameId: game.id,
  nflGame: game,
  oddsApiEventId: `event-${game.id}`,
  bookmaker: 'draftkings',
  market: 'spreads',
  selection: game.homeTeam.name,
  playerName: null,
  playerId: null,
  point: -3.5,
  priceAmerican: -110,
  group: `event-${game.id}:spread`,
  groupLabel: 'Spread',
  label: `${game.homeTeam.sleeperId} -3.5`,
  isWithdrawn: false,
  result: 'PENDING',
  gradedAt: null,
  ...over,
});

const thursdaySpread = line('line-thu', thursday);
const sundaySpread = line('line-sun', sunday);
const mondaySpread = line('line-mon', monday);

const post = (fields: [string, string][]) => {
  const body = new FormData();
  for (const [key, value] of fields) body.append(key, value);

  return action({
    request: new Request('http://test/games/parlay-challenge/entries/w', {
      method: 'POST',
      body,
    }),
    params: { id: openWeek.id },
    context: {},
  } as unknown as ActionFunctionArgs);
};

const save = (...lineIds: string[]) =>
  post([
    ['slot', '1'],
    ...lineIds.map(id => ['lineId', id] as [string, string]),
  ]);

const load = () =>
  loader({
    request: new Request('http://test/games/parlay-challenge/entries/w'),
    params: { id: openWeek.id },
    context: {},
  } as unknown as LoaderFunctionArgs);

const bodyOf = async (response: Response) =>
  (await response.json()) as { status?: string; message?: string };

describe('games.parlay-challenge.entries.$id', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    // Tuesday morning: every game is still to play.
    vi.setSystemTime(new Date('2026-10-06T14:00:00Z'));
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue(
      member as never,
    );
    vi.mocked(parlayWeekModel.getParlayWeek).mockResolvedValue(openWeek);
    vi.mocked(parlayModel.getParlaysByUserAndWeek).mockResolvedValue([]);
    vi.mocked(parlayLineModel.getOfferedParlayLines).mockResolvedValue([
      thursdaySpread,
      sundaySpread,
    ] as never);
    vi.mocked(parlayLineModel.getParlayLinesByIds).mockImplementation(
      async ids =>
        [thursdaySpread, sundaySpread, mondaySpread].filter(l =>
          ids.includes(l.id),
        ) as never,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('a week an admin has not opened', () => {
    beforeEach(() => {
      vi.mocked(parlayWeekModel.getParlayWeek).mockResolvedValue({
        ...openWeek,
        isOpen: false,
        autoManaged: true,
      });
    });

    it('shows members nothing of its board', async () => {
      const data = await bodyOf(await load());

      expect(data).toMatchObject({
        notOpenYet: 'This week is not open for parlays yet.',
        games: [],
      });
      expect(parlayLineModel.getOfferedParlayLines).not.toHaveBeenCalled();
    });

    it('refuses a parlay on it', async () => {
      const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

      expect(data).toEqual({
        status: 'error',
        message: 'This week is not open for parlays.',
      });
      expect(parlayModel.saveParlay).not.toHaveBeenCalled();
    });
  });

  it('shows the board of an open week, by game in kickoff order', async () => {
    const data = (await (await load()).json()) as {
      games: { id: string; lines: { id: string }[] }[];
    };

    expect(data.games.map(game => game.id)).toEqual([thursday.id, sunday.id]);
    expect(data.games[0].lines.map(l => l.id)).toEqual(['line-thu']);
  });

  it('saves a parlay at the prices on the board, locking at its first kickoff', async () => {
    const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

    expect(data).toEqual({
      status: 'success',
      message: 'Parlay 1 has been saved.',
    });
    const saved = vi.mocked(parlayModel.saveParlay).mock.calls[0][0];
    expect(saved).toMatchObject({
      userId: 'user-1',
      parlayWeekId: openWeek.id,
      slot: 1,
      lineIds: ['line-thu', 'line-sun', 'line-mon'],
      locksAt: thursday.gameStartTime,
    });
    expect(saved.decimalOdds).toBeCloseTo((1 + 100 / 110) ** 3, 5);
  });

  it('refuses fewer than three legs', async () => {
    const data = await bodyOf(await save('line-thu', 'line-sun'));

    expect(data.message).toBe('Add at least 3 legs.');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('refuses a line from another week', async () => {
    vi.mocked(parlayLineModel.getParlayLinesByIds).mockResolvedValue([
      thursdaySpread,
      { ...sundaySpread, parlayWeekId: 'parlay-week-5' },
      mondaySpread,
    ] as never);

    const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

    expect(data.message).toContain('not on this week');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('refuses a line left off the board, such as a D/ST to score first', async () => {
    const dstFirst = line('line-dst', sunday, {
      market: 'player_1st_td',
      selection: 'Yes',
      playerName: 'Dallas Cowboys D/ST',
      point: null,
      group: `event-${sunday.id}:first_td`,
    });
    vi.mocked(parlayLineModel.getParlayLinesByIds).mockResolvedValue([
      thursdaySpread,
      dstFirst,
      mondaySpread,
    ] as never);

    const data = await bodyOf(await save('line-thu', 'line-dst', 'line-mon'));

    expect(data.message).toContain('not on this week');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('refuses a price that moved after the page loaded', async () => {
    vi.mocked(parlayLineModel.getParlayLinesByIds).mockResolvedValue([
      thursdaySpread,
      { ...sundaySpread, isWithdrawn: true },
      mondaySpread,
    ] as never);

    const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

    expect(data.message).toBe(
      `The price moved on ${sundaySpread.label} (${sunday.awayTeam.mascot} at ${sunday.homeTeam.mascot}). Take that leg off and add it again at the new price.`,
    );
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('refuses a leg whose game has kicked off', async () => {
    vi.setSystemTime(new Date('2026-10-09T01:00:00Z'));

    const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

    expect(data.message).toContain('kicked off');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('will not change a parlay once it has locked', async () => {
    vi.setSystemTime(new Date('2026-10-09T01:00:00Z'));
    vi.mocked(parlayModel.getParlaysByUserAndWeek).mockResolvedValue([
      {
        id: 'parlay-1',
        slot: 1,
        locksAt: thursday.gameStartTime,
        legs: [{ line: { nflGame: thursday } }],
      },
    ] as never);

    const data = await bodyOf(await save('line-sun'));

    expect(data.message).toBe('Parlay 1 locked at its first kickoff.');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
    expect(parlayModel.deleteParlay).not.toHaveBeenCalled();
  });

  it('clears a parlay, naming the slot so the page can empty its draft', async () => {
    vi.mocked(parlayModel.getParlaysByUserAndWeek).mockResolvedValue([
      {
        id: 'parlay-2',
        slot: 2,
        locksAt: thursday.gameStartTime,
        legs: [{ line: { nflGame: thursday } }],
      },
    ] as never);

    const data = (await (
      await post([
        ['slot', '2'],
        ['_action', 'clear'],
      ])
    ).json()) as { status?: string; cleared?: number };

    expect(data).toMatchObject({ status: 'success', cleared: 2 });
    expect(parlayModel.deleteParlay).toHaveBeenCalledWith(
      member.id,
      openWeek.id,
      2,
    );
  });

  describe('the same parlay again', () => {
    // Saved before Sunday's price moved, so under that line's old ID.
    const savedIn = (slot: number) =>
      vi.mocked(parlayModel.getParlaysByUserAndWeek).mockResolvedValue([
        {
          id: `parlay-${slot}`,
          slot,
          locksAt: thursday.gameStartTime,
          legs: [
            { line: mondaySpread },
            {
              line: { ...sundaySpread, id: 'line-sun-old', isWithdrawn: true },
            },
            { line: thursdaySpread },
          ],
        },
      ] as never);

    it('refuses it in another slot, leaving the first as it was', async () => {
      savedIn(2);

      const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

      expect(data).toEqual({
        status: 'error',
        message:
          'This is the same as Parlay 2. Change at least one leg to save.',
      });
      expect(parlayModel.saveParlay).not.toHaveBeenCalled();
      expect(parlayModel.deleteParlay).not.toHaveBeenCalled();
    });

    it('saves it again in its own slot', async () => {
      savedIn(1);

      const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

      expect(data.status).toBe('success');
    });

    it('lets another member save it, checking only their own parlays', async () => {
      vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue({
        id: 'user-2',
      } as never);

      const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

      expect(data.status).toBe('success');
      expect(parlayModel.getParlaysByUserAndWeek).toHaveBeenCalledWith(
        'user-2',
        openWeek.id,
      );
    });
  });

  it('allows only three parlays a week', async () => {
    const data = await bodyOf(
      await post([
        ['slot', '4'],
        ['lineId', 'line-thu'],
        ['lineId', 'line-sun'],
        ['lineId', 'line-mon'],
      ]),
    );

    expect(data.status).toBe('error');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });

  it('refuses changes once the week is scored', async () => {
    vi.mocked(parlayWeekModel.getParlayWeek).mockResolvedValue({
      ...openWeek,
      isWeekScored: true,
    });

    const data = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));

    expect(data.message).toBe('This week has been scored.');
    expect(parlayModel.saveParlay).not.toHaveBeenCalled();
  });
  it('prices legs from one game as a same-game parlay', async () => {
    const total = line('line-thu-over', thursday, {
      market: 'totals',
      selection: 'Over',
      point: 47.5,
      group: `event-${thursday.id}:total`,
    });
    const passing = line('line-thu-pass', thursday, {
      market: 'player_pass_yds',
      selection: 'Over',
      playerName: 'Dak Prescott',
      playerTeam: thursday.homeTeam.name,
      point: 265.5,
      group: `event-${thursday.id}:pass_yds:Dak Prescott`,
    });
    vi.mocked(parlayLineModel.getParlayLinesByIds).mockResolvedValue([
      total,
      passing,
      sundaySpread,
    ] as never);

    await save('line-thu-over', 'line-thu-pass', 'line-sun');

    const saved = vi.mocked(parlayModel.saveParlay).mock.calls[0][0];
    // Passing yards and the over win together, so it pays under the product.
    expect(saved.decimalOdds).toBeLessThan((1 + 100 / 110) ** 3);
    expect(saved.decimalOdds).toBeGreaterThan((1 + 100 / 110) ** 2);
  });

  it('allows only one parlay in Super Bowl week', async () => {
    vi.mocked(parlayWeekModel.getParlayWeek).mockResolvedValue({
      ...openWeek,
      weekNumber: 22,
    });

    const second = await bodyOf(
      await post([
        ['slot', '2'],
        ['lineId', 'line-thu'],
        ['lineId', 'line-sun'],
        ['lineId', 'line-mon'],
      ]),
    );
    expect(second.status).toBe('error');

    const first = await bodyOf(await save('line-thu', 'line-sun', 'line-mon'));
    expect(first.status).toBe('success');

    const page = (await (await load()).json()) as { slots: unknown[] };
    expect(page.slots).toHaveLength(1);
  });
});
