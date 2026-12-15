import fixture from './draftkings-week6.json';
import { vi } from 'vitest';

/** What each call costs, as The Odds API reports it for these markets. */
export const CREDITS = { events: 0, gameOdds: 3, props: 12 };

const reply = (body: unknown, cost: number, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'x-requests-last': String(cost),
      'x-requests-remaining': '480',
    },
  });

/**
 * Replaces `fetch` with The Odds API answering from the recorded week 6 pull,
 * so no test ever spends a real credit. `withoutGameLines` leaves events out
 * of the game-lines answer, as DraftKings does before it has priced a game;
 * `failProps` makes those events' props call fail.
 */
export function stubOddsApi({
  withoutGameLines = [] as string[],
  failProps = [] as string[],
} = {}) {
  const urls: URL[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    const props = /\/events\/(\w+)\/odds$/.exec(url.pathname);
    if (props) {
      if (failProps.includes(props[1]))
        return reply({ message: 'nope' }, 0, 422);
      return reply(
        (fixture.eventOdds as Record<string, unknown>)[props[1]],
        CREDITS.props,
      );
    }
    if (url.pathname.endsWith('/events')) {
      return reply(fixture.events, CREDITS.events);
    }
    return reply(
      fixture.gameOdds.filter(game => !withoutGameLines.includes(game.id)),
      CREDITS.gameOdds,
    );
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  return {
    fetchMock,
    /** The props calls made, which is where the credits go. */
    propCalls: () =>
      urls.filter(url => /\/events\/\w+\/odds$/.test(url.pathname)),
  };
}

export const WEEK6_EVENT_IDS = fixture.events.map(event => event.id);
