export const DAYS_AHEAD = 30;
export const SERVER_DISCORD_ID = `214093545747906562`;
export const SERVER_DISCORD_ADMIN_ROLE_ID = `214097556051984385`;
export const SERVER_DISCORD_PODCAST_ADMIN_ROLE_ID = `1006075042293108746`;
/**
 * The placeholder account that holds unclaimed teams, for when nobody has set
 * a different one on /admin/settings.
 */
export const SLEEPER_ADMIN_ID = `329096543967641600`;

export const FIRST_YEAR = 2018;
/** The last fantasy week: the playoffs end here, from section 13 of the rules. */
export const LAST_FANTASY_WEEK = 17;
export const OMNI_YEAR = 2025;
/** The Omni seasons with a rules page. */
export const OMNI_RULES_YEARS = [2025];

export enum Leagues {
  admiral = 'admiral',
  champions = 'champions',
  dragon = 'dragon',
  galaxy = 'galaxy',
  monarch = 'monarch',
}
/** A league's name as it is shown and as League.name stores it: "Admiral". */
export const leagueLabel = (league: Leagues) =>
  league.charAt(0).toUpperCase() + league.slice(1);
export const isLeagueName = (value: string): value is Leagues =>
  value in Leagues;

/**
 * Discord embed sidebar colours per league, keyed lowercase because League.name
 * is stored capitalized ("Admiral").
 */
export const LEAGUE_EMBED_COLORS: Record<Leagues, number> = {
  admiral: 0x15c9bf,
  champions: 0xc29f04,
  dragon: 0x1f8b4c,
  galaxy: 0x3498db,
  monarch: 0xab59b6,
};
export const DEFAULT_EMBED_COLOR = 0x00ff00;

export const leagueEmbedColor = (leagueName: string) =>
  LEAGUE_EMBED_COLORS[leagueName.toLowerCase() as Leagues] ??
  DEFAULT_EMBED_COLOR;

type RoundName = {
  key: string;
  label: string;
};
export const roundNameMapping: RoundName[] = [
  { key: 'ROUND_OF_64', label: 'Round of 64' },
  { key: 'ROUND_OF_32', label: 'Round of 32' },
  { key: 'ROUND_OF_16', label: 'Round of 16' },
  { key: 'ROUND_OF_8', label: 'Quarterfinals' },
  { key: 'ROUND_OF_4', label: 'Semifinals' },
  { key: 'ROUND_OF_2', label: 'Finals' },
];

export const SPORTS_LIST = [
  {
    id: 'golfm',
    name: 'Golf - Mens',
  },
  {
    id: 'golfw',
    name: 'Golf - Womens',
  },
  {
    id: 'tennism',
    name: 'Tennis - Mens',
  },
  {
    id: 'tennisw',
    name: 'Tennis - Womens',
  },
  {
    id: 'mlb',
    name: 'MLB',
  },
  {
    id: 'nhl',
    name: 'NHL',
  },
  {
    id: 'nba',
    name: 'NBA',
  },
  {
    id: 'nfl',
    name: 'NFL',
  },
  {
    id: 'ncaam',
    name: 'NCAA Basketball - Mens',
  },
  {
    id: 'ncaaw',
    name: 'NCAA Basketball - Womens',
  },
  {
    id: 'ncaaf',
    name: 'NCAA Football',
  },
  {
    id: 'lol',
    name: 'LoL World Championship',
  },
  {
    id: 'darts',
    name: 'PDC Darts World Championship',
  },
  {
    id: 'ncaalm',
    name: 'NCAA Lacrosse - Mens',
  },
  {
    id: 'nascar',
    name: 'NASCAR',
  },
  {
    id: 'f1',
    name: 'F1',
  },
  {
    id: 'mls',
    name: 'MLS',
  },
  {
    id: 'uefa',
    name: 'UEFA Champions League',
  },
  {
    id: 'afl',
    name: 'Aussie Rules AFL Premiership',
  },
]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(sport => ({
    name: sport.name,
    value: sport.id,
  }));
