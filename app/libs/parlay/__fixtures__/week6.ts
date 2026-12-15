import raw from './draftkings-week6.json';
import {
  type OddsApiEventOdds,
  mergeEventOdds,
  oddsApiEvent,
  oddsApiEventOdds,
} from '~/libs/parlay/markets';

/**
 * Four real games from a DraftKings pull before week 6 of 2026, each with its
 * game lines and props merged as the fetch merges them.
 */
export const WEEK6_EVENTS: OddsApiEventOdds[] = raw.events.map(entry => {
  const event = oddsApiEvent.parse(entry);
  const parse = (value: unknown) =>
    value === undefined ? null : oddsApiEventOdds.parse(value);
  return mergeEventOdds(
    event,
    parse(raw.gameOdds.find(game => game.id === event.id)),
    parse((raw.eventOdds as Record<string, unknown>)[event.id]),
  );
});

/** The teams in these games, as NFLTeam stores them. */
export const WEEK6_TEAMS: Record<string, { abbr: string; mascot: string }> = {
  'Dallas Cowboys': { abbr: 'DAL', mascot: 'Cowboys' },
  'Tampa Bay Buccaneers': { abbr: 'TB', mascot: 'Buccaneers' },
  'Miami Dolphins': { abbr: 'MIA', mascot: 'Dolphins' },
  'Cincinnati Bengals': { abbr: 'CIN', mascot: 'Bengals' },
  'Green Bay Packers': { abbr: 'GB', mascot: 'Packers' },
  'Chicago Bears': { abbr: 'CHI', mascot: 'Bears' },
  'Los Angeles Rams': { abbr: 'LAR', mascot: 'Rams' },
  'Buffalo Bills': { abbr: 'BUF', mascot: 'Bills' },
};

export const week6Abbreviation = (teamName: string) =>
  WEEK6_TEAMS[teamName].abbr;

const team = (name: string) => ({
  id: `team-${WEEK6_TEAMS[name].abbr}`,
  sleeperId: WEEK6_TEAMS[name].abbr,
  name,
  location: name.slice(0, name.lastIndexOf(' ')),
  mascot: WEEK6_TEAMS[name].mascot,
  logo: null,
});

/** The same four games as NFLGame rows, teams included, before kickoff. */
export const WEEK6_NFL_GAMES = raw.events.map(event => {
  const homeTeam = team(event.home_team);
  const awayTeam = team(event.away_team);
  return {
    id: `game-${homeTeam.sleeperId}`,
    sleeperGameId: `sleeper-${homeTeam.sleeperId}`,
    status: 'pre_game',
    gameStartTime: new Date(event.commence_time),
    year: 2026,
    week: 6,
    homeTeamId: homeTeam.id,
    homeTeam,
    homeTeamScore: 0,
    awayTeamId: awayTeam.id,
    awayTeam,
    awayTeamScore: 0,
  };
});

/** 8am Eastern on the Tuesday before Thursday's kickoff: week 6 opens. */
export const WEEK6_OPENS = new Date('2026-10-06T12:00:00Z');
