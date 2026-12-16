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
  return sleeperFetch(
    `/v1/stats/nfl/regular/${year}/${week}${query ? `?${query}` : ''}`,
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
 */
export async function getNflScores(year: number, week: number) {
  const query = `query scores {
          scores(sport: "nfl",season_type: "regular",season: "${year}",week: ${week}){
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
  const result = await graphQLClient.request<SleeperGraphqlNflGames>(query);
  return sleeperGraphqlNflGames.parse(result);
}
