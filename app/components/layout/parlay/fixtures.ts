import type { ParlayGameView, ParlayLegView } from './types';
import {
  WEEK6_EVENTS,
  WEEK6_TEAMS,
  week6Abbreviation,
} from '~/libs/parlay/__fixtures__/week6';
import { offeredLines } from '~/libs/parlay/markets';
import type { ParlayLegResult } from '~/libs/parlay/odds';

/**
 * Real DraftKings lines for four week 6 games of 2026, run through the same
 * code that will turn a live fetch into the board.
 */
export const WEEK6_GAMES: ParlayGameView[] = WEEK6_EVENTS.map(event => {
  const kickoff = new Date(event.commence_time);
  return {
    id: event.id,
    awayTeam: WEEK6_TEAMS[event.away_team].mascot,
    homeTeam: WEEK6_TEAMS[event.home_team].mascot,
    kickoff,
    lines: offeredLines(event, week6Abbreviation).map(line => ({
      ...line,
      id: [line.group, line.playerName, line.selection, line.point].join('|'),
      gameId: event.id,
      playerTeam: null,
      kickoff,
    })),
  };
});

/** Thursday morning, before the week's first kickoff. */
export const BEFORE_KICKOFF = new Date('2026-10-08T16:00:00Z');
/** Thursday night, with Buccaneers at Cowboys under way. */
export const THURSDAY_NIGHT = new Date('2026-10-09T02:00:00Z');

/**
 * A leg from one of the games, by what the slip calls it: `leg(0, 'DAL -8.5',
 * 'Spread')`, with a result if it has one.
 */
export function leg(
  game: number,
  label: string,
  groupLabel: string,
  result?: ParlayLegResult,
): ParlayLegView {
  const { awayTeam, homeTeam, lines } = WEEK6_GAMES[game];
  const found = lines.find(
    line => line.label === label && line.groupLabel === groupLabel,
  );
  if (!found) throw new Error(`No fixture line ${label}, ${groupLabel}`);
  return { ...found, gameLabel: `${awayTeam} at ${homeTeam}`, result };
}
