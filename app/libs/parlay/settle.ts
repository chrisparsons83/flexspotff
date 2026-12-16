import { MARKETS, type MarketKey } from './markets';
import type { ParlayLegResult } from './odds';
import type { SleeperStatsJson } from '~/libs/sleeper/schemas';

type Settled = Exclude<ParlayLegResult, 'PENDING'>;

/** What a line needs to be settled: the bet, not its price. */
type SettleableLine = {
  market: MarketKey;
  selection: string;
  point: number | null;
};

type SleeperStatLine = SleeperStatsJson[string];

/**
 * A game line from the final score. A moneyline on a tie pushes, as
 * DraftKings settles a two-way moneyline.
 */
export function settleGameLine(
  line: SettleableLine,
  game: {
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
  },
): Settled {
  const total = game.homeScore + game.awayScore;
  if (line.market === 'totals') {
    return overUnder(line.selection, total, line.point);
  }

  const backingHome = line.selection === game.homeTeam;
  if (!backingHome && line.selection !== game.awayTeam) return 'VOID';
  const margin = backingHome
    ? game.homeScore - game.awayScore
    : game.awayScore - game.homeScore;

  if (line.market === 'h2h') {
    return margin > 0 ? 'WON' : margin < 0 ? 'LOST' : 'PUSH';
  }
  const covered = margin + (line.point ?? 0);
  return covered > 0 ? 'WON' : covered < 0 ? 'LOST' : 'PUSH';
}

/**
 * The stat a player prop settles on, from the player's Sleeper line for the
 * week, or null when the market is settled by hand.
 */
function propStat(market: MarketKey, stats: SleeperStatLine): number | null {
  const n = (value: number | undefined) => value ?? 0;
  switch (MARKETS[market].stat) {
    case 'pass_yds':
      return n(stats.pass_yd);
    case 'pass_tds':
      return n(stats.pass_td);
    case 'pass_int':
      return n(stats.pass_int);
    case 'rush_yds':
      return n(stats.rush_yd);
    case 'rec_yds':
      return n(stats.rec_yd);
    case 'receptions':
      return n(stats.rec);
    case 'rush_rec_yds':
      return n(stats.rush_yd) + n(stats.rec_yd);
    case 'tds':
      // Any touchdown the player scores himself, returns and defensive
      // scores included; a passing touchdown is not one. Sleeper counts a
      // player's itself. Without that count (a D/ST row has none) every kind
      // is added up: Sleeper files a return as `st_td`, not under rushing or
      // receiving, and a defence's scores as `def_td` and `def_st_td`.
      return (
        stats.anytime_tds ??
        n(stats.rush_td) +
          n(stats.rec_td) +
          n(stats.st_td) +
          n(stats.idp_def_td) +
          n(stats.kick_ret_td) +
          n(stats.punt_ret_td) +
          n(stats.off_fum_rec_td) +
          n(stats.def_td) +
          n(stats.def_st_td)
      );
    case 'first_td':
      return n(stats.first_td);
    case 'sacks':
      return n(stats.idp_sack);
    case 'fgm':
      return (
        n(stats.fgm_0_19) +
        n(stats.fgm_20_29) +
        n(stats.fgm_30_39) +
        n(stats.fgm_40_49) +
        n(stats.fgm_50p)
      );
    default:
      return null;
  }
}

/**
 * A player prop from the player's stats for the week. A player who did not
 * play, either with no Sleeper line or listed for the game and never on the
 * field, voids the leg, as DraftKings settles it. A market the stats cannot
 * settle stays pending for an admin.
 */
export function settleProp(
  line: SettleableLine,
  stats: SleeperStatLine | undefined,
): ParlayLegResult {
  if (!stats || (stats.gms_active && !stats.gp)) return 'VOID';
  const value = propStat(line.market, stats);
  if (value === null) return 'PENDING';
  if (line.selection === 'Yes') return value >= 1 ? 'WON' : 'LOST';
  return overUnder(line.selection, value, line.point);
}

function overUnder(
  selection: string,
  value: number,
  point: number | null,
): Settled {
  if (point === null) return 'VOID';
  if (value === point) return 'PUSH';
  const over = value > point;
  if (selection === 'Over') return over ? 'WON' : 'LOST';
  if (selection === 'Under') return over ? 'LOST' : 'WON';
  return 'VOID';
}
