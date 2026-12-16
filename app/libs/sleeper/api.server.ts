import { countSleeperCall, sleeperFetch } from './client.server';
import {
  sleeperAdpJson,
  sleeperBestBallDraftPicksJson,
  sleeperDraftJson,
  sleeperDraftListJson,
  sleeperDraftPicksJson,
  sleeperGraphqlNflGames,
  sleeperGuillotineRostersJson,
  sleeperLeagueInfoJson,
  sleeperLeagueUsersJson,
  sleeperMatchupJson,
  sleeperNflPlayersJson,
  sleeperNflStateJson,
  sleeperProjectionsJson,
  sleeperRosterOwnersJson,
  sleeperRosterSettingsJson,
  sleeperRostershipJson,
  sleeperStatsJson,
  sleeperSurvivorRostersJson,
  sleeperTeamJson,
  sleeperTransactionsJson,
  sleeperUserJson,
  type SleeperGraphqlNflGames,
} from './schemas';
import { sleeperBracketJson, type BracketKind } from '~/libs/bracket';
import { graphQLClient } from '~/services/sleeperGraphql.server';
import { fromSleeperWeek, toSleeperWeek } from '~/utils/nfl-weeks';

/**
 * Typed wrappers around the Sleeper endpoints we use. Sync libraries and admin
 * routes should call these rather than building URLs themselves.
 */

export const getNflState = () =>
  sleeperFetch('/v1/state/nfl', sleeperNflStateJson);

export const getNflPlayers = () =>
  sleeperFetch('/v1/players/nfl', sleeperNflPlayersJson);

export const getLeagueInfo = (sleeperLeagueId: string) =>
  sleeperFetch(`/v1/league/${sleeperLeagueId}`, sleeperLeagueInfoJson);

/** Full roster rows, including win/loss settings and metadata. */
export const getLeagueRosters = (sleeperLeagueId: string) =>
  sleeperFetch(`/v1/league/${sleeperLeagueId}/rosters`, sleeperTeamJson);

/** The same endpoint, narrowed to the roster -> owner mapping. */
export const getLeagueRosterOwners = (sleeperLeagueId: string) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/rosters`,
    sleeperRosterOwnersJson,
  );

/** The same endpoint again, with what a guillotine league reads off a roster. */
export const getGuillotineRosters = (sleeperLeagueId: string) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/rosters`,
    sleeperGuillotineRostersJson,
  );

/** The same endpoint again, with a survivor pool's picks and eliminations. */
export const getSurvivorRosters = (sleeperLeagueId: string) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/rosters`,
    sleeperSurvivorRostersJson,
  );

/** The same endpoint again, with every roster setting exactly as Sleeper has it. */
export const getRosterSettings = (sleeperLeagueId: string) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/rosters`,
    sleeperRosterSettingsJson,
  );

/** One postseason bracket, or null before Sleeper has generated it. */
export const getLeagueBracket = (
  sleeperLeagueId: string,
  bracket: BracketKind,
) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/${bracket.toLowerCase()}_bracket`,
    sleeperBracketJson.nullable(),
  );

export const getLeagueUsers = (sleeperLeagueId: string) =>
  sleeperFetch(`/v1/league/${sleeperLeagueId}/users`, sleeperLeagueUsersJson);

/**
 * A single account, for someone who has left a league and so is missing from
 * its users list.
 */
export const getSleeperUser = (sleeperUserId: string) =>
  sleeperFetch(`/v1/user/${sleeperUserId}`, sleeperUserJson);

export const getLeagueMatchups = (sleeperLeagueId: string, week: number) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/matchups/${week}`,
    sleeperMatchupJson,
  );

/**
 * Every transaction Sleeper filed under `week` - waivers, free agent adds and
 * trades together. Note that Sleeper files a Wednesday waiver batch under the
 * *outgoing* leg, so callers after a specific batch should fetch more than one
 * week and select by `status_updated`. See waiver-sync.server.ts.
 */
export const getLeagueTransactions = (sleeperLeagueId: string, week: number) =>
  sleeperFetch(
    `/v1/league/${sleeperLeagueId}/transactions/${week}`,
    sleeperTransactionsJson,
  );

export const getLeagueDrafts = (sleeperLeagueId: string) =>
  sleeperFetch(`/v1/league/${sleeperLeagueId}/drafts`, sleeperDraftListJson);

export const getDraft = (sleeperDraftId: string) =>
  sleeperFetch(`/v1/draft/${sleeperDraftId}`, sleeperDraftJson);

export const getDraftPicks = (sleeperDraftId: string) =>
  sleeperFetch(`/v1/draft/${sleeperDraftId}/picks`, sleeperDraftPicksJson);

/** Draft picks with the `picked_by` owner ID, which the ADP sync keys on. */
export const getDraftPicksWithOwners = (sleeperDraftId: string) =>
  sleeperFetch(`/v1/draft/${sleeperDraftId}/picks`, sleeperAdpJson);

export const getBestBallDraftPicks = (sleeperDraftId: string) =>
  sleeperFetch(
    `/v1/draft/${sleeperDraftId}/picks`,
    sleeperBestBallDraftPicksJson,
  );

export const getWeeklyStats = (
  year: number,
  week: number,
  positions: string[] = [],
) => {
  const query = positions.map(p => `position[]=${p}`).join('&');
  // Postseason weeks (19 and up) are Sleeper's `post` weeks 1 to 4.
  const sleeper = toSleeperWeek(week);
  return sleeperFetch(
    `/v1/stats/nfl/${sleeper.seasonType}/${year}/${sleeper.week}${
      query ? `?${query}` : ''
    }`,
    sleeperStatsJson,
  );
};

/**
 * Rostership and projections live on api.sleeper.com rather than
 * api.sleeper.app, hence the base URL override.
 */
const SLEEPER_COM_BASE = 'https://api.sleeper.com';

export const getRostership = (year: number, week: number) =>
  sleeperFetch(
    `/players/nfl/research/regular/${year}/${week}`,
    sleeperRostershipJson,
    SLEEPER_COM_BASE,
  );

export const getProjections = (year: number, week: number) =>
  sleeperFetch(
    `/v1/projections/nfl/regular/${year}/${week}`,
    sleeperProjectionsJson,
    SLEEPER_COM_BASE,
  );

/**
 * NFL scores only exist behind Sleeper's GraphQL endpoint, so this one doesn't
 * go through `sleeperFetch`.
 *
 * A postseason week (19 and up) is asked for as Sleeper's `post` week and its
 * games come back numbered as ours. Sleeper also lists placeholder games for
 * matchups not set yet ("TBD", "NFC Divisional (win)"). Their teams match no
 * NFL team, so the schedule sync skips them; once a round is played Sleeper
 * marks its leftover placeholder canceled, and that is dropped here.
 */
export async function getNflScores(year: number, week: number) {
  const sleeper = toSleeperWeek(week);
  const query = `query scores {
          scores(sport: "nfl",season_type: "${sleeper.seasonType}",season: "${year}",week: ${sleeper.week}){
            date
            game_id
            metadata
            season
            season_type
            sport
            status
            week
          }
        }`;
  countSleeperCall();
  const result = sleeperGraphqlNflGames.parse(
    await graphQLClient.request<SleeperGraphqlNflGames>(query),
  );
  if (sleeper.seasonType === 'regular') return result;

  return {
    scores: result.scores
      .filter(game => game.status !== 'canceled')
      .map(game => ({
        ...game,
        week: fromSleeperWeek('post', game.week),
      })),
  };
}
