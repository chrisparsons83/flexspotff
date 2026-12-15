import { fetchSpreadLines, fetchSpreadLinesResult } from './pool-odds.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';

// Far enough ahead that both games are always still to play.
const YEAR = 2030;
const WEEK = 12;
const games = [
  {
    gameStartTime: new Date('2030-11-29T18:00:00Z'),
    homeTeam: { name: 'Kansas City Chiefs' },
  },
  {
    gameStartTime: new Date('2030-11-30T01:15:00Z'),
    homeTeam: { name: 'Kansas City Chiefs' },
  },
];

const realSpreadsApiKey = process.env.SPREADS_API_KEY;
const realFetch = globalThis.fetch;

function oddsResponse(
  outcomes: { name: string; price: number; point?: number }[],
) {
  return [
    {
      id: 'odds-1',
      sport_key: 'americanfootball_nfl',
      sport_title: 'NFL',
      commence_time: '2026-11-29T18:00:00Z',
      home_team: 'Kansas City Chiefs',
      away_team: 'Buffalo Bills',
      bookmakers: [
        {
          key: 'draftkings',
          title: 'DraftKings',
          last_update: '2026-11-24T13:00:00Z',
          markets: [{ key: 'spreads', outcomes }],
        },
      ],
    },
  ];
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'x-requests-last': '3', 'x-requests-remaining': '480' },
  });

const kcByThree = () =>
  reply(
    oddsResponse([
      { name: 'Kansas City Chiefs', price: -110, point: -3 },
      { name: 'Buffalo Bills', price: -110, point: 3 },
    ]),
  );

describe('pool odds', () => {
  beforeEach(async () => {
    process.env.SPREADS_API_KEY = 'test-key';
    await prisma.nflWeekGameOdds.deleteMany();
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realSpreadsApiKey === undefined) delete process.env.SPREADS_API_KEY;
    else process.env.SPREADS_API_KEY = realSpreadsApiKey;
  });

  it('names the status and the API message when the response is not OK', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply({ message: 'Invalid API key' }, 401)),
    );

    await expect(fetchSpreadLines(YEAR, WEEK, games)).rejects.toThrow(
      'The Odds API returned 401: Invalid API key',
    );
  });

  it('reports the non-OK response as a concrete automation failure reason', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply({ message: 'Invalid commenceTimeFrom' }, 422)),
    );

    await expect(fetchSpreadLinesResult(YEAR, WEEK, games)).resolves.toEqual({
      ok: false,
      reason: {
        kind: 'api-error',
        message: 'The Odds API returned 422: Invalid commenceTimeFrom',
      },
    });
  });

  it('does not record an outcome without a point as a zero line', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        reply(
          oddsResponse([
            { name: 'Kansas City Chiefs', price: -110 },
            { name: 'Buffalo Bills', price: -110, point: 3.5 },
          ]),
        ),
      ),
    );

    const lines = await fetchSpreadLines(YEAR, WEEK, games);

    expect(lines.has('Kansas City Chiefs')).toBe(false);
    expect(lines.get('Buffalo Bills')).toBe(3.5);
    expect(lines.size).toBe(1);
  });

  it('asks for the moneylines and totals too, so the Parlay Challenge can share the call', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL) => kcByThree());
    vi.stubGlobal('fetch', fetch);

    await fetchSpreadLines(YEAR, WEEK, games);

    const url = new URL(String(fetch.mock.calls[0][0]));
    expect(url.searchParams.get('markets')).toBe('h2h,spreads,totals');
    expect(url.searchParams.get('bookmakers')).toBe('draftkings');
  });

  it('reads a fresh stored fetch instead of calling again', async () => {
    const fetch = vi.fn(async () => kcByThree());
    vi.stubGlobal('fetch', fetch);

    await fetchSpreadLines(YEAR, WEEK, games);
    const lines = await fetchSpreadLines(YEAR, WEEK, games);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(lines.get('Kansas City Chiefs')).toBe(-3);
  });

  it('calls again once the stored fetch is six hours old', async () => {
    const fetch = vi.fn(async () => kcByThree());
    vi.stubGlobal('fetch', fetch);

    await fetchSpreadLines(YEAR, WEEK, games);
    await prisma.nflWeekGameOdds.updateMany({
      data: { fetchedAt: new Date(Date.now() - 6 * 60 * 60 * 1000) },
    });
    await fetchSpreadLines(YEAR, WEEK, games);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('calls again when a game still to play has no spread stored', async () => {
    const fetch = vi.fn(async () => kcByThree());
    vi.stubGlobal('fetch', fetch);

    await fetchSpreadLines(YEAR, WEEK, games);
    await fetchSpreadLines(YEAR, WEEK, [
      ...games,
      {
        gameStartTime: new Date('2030-11-30T18:00:00Z'),
        homeTeam: { name: 'Dallas Cowboys' },
      },
    ]);

    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
