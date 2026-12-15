import fixture from './__fixtures__/draftkings-week6.json';
import { fetchParlayOdds } from './odds-api.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import { fetchSpreadLines } from '~/libs/side-games/pool-odds.server';

const realKey = process.env.SPREADS_API_KEY;
const realFetch = globalThis.fetch;

const window = {
  year: 2026,
  week: 6,
  games: fixture.events.map(event => ({
    gameStartTime: new Date(event.commence_time),
    homeTeam: { name: event.home_team },
  })),
  now: new Date('2026-10-08T00:00:00Z'),
};

const reply = (body: unknown, cost: number, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'x-requests-last': String(cost),
      'x-requests-remaining': '480',
    },
  });

/** Answers each endpoint from the fixture, and records what was asked. */
function stubApi({ failProps = [] as string[] } = {}) {
  const urls: URL[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    const props = /\/events\/(\w+)\/odds$/.exec(url.pathname);
    if (props) {
      if (failProps.includes(props[1]))
        return reply({ message: 'nope' }, 0, 422);
      return reply(
        (fixture.eventOdds as Record<string, unknown>)[props[1]],
        12,
      );
    }
    if (url.pathname.endsWith('/events')) return reply(fixture.events, 0);
    return reply(fixture.gameOdds, 3);
  }) as typeof fetch;
  return urls;
}

/** The week's game lines call, as against one game's props. */
const gameLineCalls = (urls: URL[]) =>
  urls.filter(url => url.pathname.endsWith('americanfootball_nfl/odds'));

describe('fetchParlayOdds', () => {
  beforeEach(async () => {
    process.env.SPREADS_API_KEY = 'test-key';
    await prisma.nflWeekGameOdds.deleteMany();
    // The Spread Pool reads the clock itself.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(window.now);
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.SPREADS_API_KEY;
    else process.env.SPREADS_API_KEY = realKey;
  });

  it('asks only for the week, DraftKings and the chosen markets', async () => {
    const urls = stubApi();
    await fetchParlayOdds(window);

    const [games, events, ...props] = urls;
    expect(events.searchParams.get('commenceTimeFrom')).toBe(
      '2026-10-08T00:00:00Z',
    );
    expect(gameLineCalls([games])).toHaveLength(1);
    expect(games.searchParams.get('markets')).toBe('h2h,spreads,totals');
    expect(games.searchParams.get('bookmakers')).toBe('draftkings');
    expect(props).toHaveLength(fixture.events.length);
    expect(props[0].searchParams.get('markets')).toContain(
      'player_reception_yds_alternate',
    );
  });

  it('merges each game lines and props, and adds up the credits', async () => {
    stubApi();
    const result = await fetchParlayOdds(window);

    const dallas = result.events[0].bookmakers[0].markets.map(m => m.key);
    expect(dallas).toEqual(
      expect.arrayContaining(['h2h', 'spreads', 'player_anytime_td']),
    );
    expect(result.usage).toEqual({
      spent: 3 + 12 * fixture.events.length,
      remaining: 480,
    });
    expect(result.propFailures).toEqual([]);
  });

  it('keeps a game whose props fail, with its game lines', async () => {
    stubApi({ failProps: [fixture.events[0].id] });
    const result = await fetchParlayOdds(window);

    expect(result.propFailures).toEqual([
      {
        eventId: fixture.events[0].id,
        message: expect.stringContaining('422'),
      },
    ]);
    expect(result.events[0].bookmakers[0].markets.map(m => m.key)).toEqual([
      'h2h',
      'spreads',
      'totals',
    ]);
  });

  it('skips the props call, and its credits, for games it is told to', async () => {
    const urls = stubApi();
    const skip = fixture.events[0].id;
    const result = await fetchParlayOdds({
      ...window,
      propsFor: event => event.id !== skip,
    });

    const propCalls = urls.filter(url => url.pathname.includes('/events/'));
    expect(propCalls).toHaveLength(fixture.events.length - 1);
    expect(propCalls.some(url => url.pathname.includes(skip))).toBe(false);
    expect(result.propEventIds).not.toContain(skip);
    expect(result.gameLineEventIds).toContain(skip);
    expect(result.usage.spent).toBe(3 + 12 * (fixture.events.length - 1));
  });

  it('reads game lines the Spread Pool already fetched, paying only for props', async () => {
    const poolUrls = stubApi();
    await fetchSpreadLines(window.year, window.week, window.games);
    expect(gameLineCalls(poolUrls)).toHaveLength(1);

    const urls = stubApi();
    const result = await fetchParlayOdds(window);

    expect(gameLineCalls(urls)).toHaveLength(0);
    expect(result.usage.spent).toBe(12 * fixture.events.length);
    expect(result.events[0].bookmakers[0].markets.map(m => m.key)).toEqual(
      expect.arrayContaining(['h2h', 'spreads', 'totals']),
    );
  });

  it('leaves the Spread Pool nothing to pay for once the board is fetched', async () => {
    stubApi();
    await fetchParlayOdds(window);

    const urls = stubApi();
    const spreads = await fetchSpreadLines(
      window.year,
      window.week,
      window.games,
    );

    expect(urls).toHaveLength(0);
    expect(spreads.size).toBeGreaterThan(0);
  });

  it('prices the game lines again when told to refresh', async () => {
    stubApi();
    await fetchParlayOdds(window);
    const urls = stubApi();
    await fetchParlayOdds({ ...window, refresh: true });

    expect(gameLineCalls(urls)).toHaveLength(1);
  });

  it('refuses to run without a key', async () => {
    delete process.env.SPREADS_API_KEY;
    await expect(fetchParlayOdds(window)).rejects.toThrow(
      'SPREADS_API_KEY is missing.',
    );
  });
});
