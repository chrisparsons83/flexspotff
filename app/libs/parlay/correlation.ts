/**
 * Same-game parlay pricing.
 *
 * Legs from different games are independent, and a parlay of them pays the
 * product of their odds. Legs from one game are not: a quarterback's passing
 * yards, his top receiver's yards and the game's over tend to hit together, so
 * multiplying their odds overpays. Sportsbooks price a same-game parlay from
 * the chance that every leg wins together instead.
 *
 * DraftKings does not publish its model, and it runs on their servers, so
 * there is nothing of theirs to copy. This follows the method the industry
 * describes: each leg's chance comes from its price, the legs of one game are
 * tied together by a Gaussian copula with the correlations below, and the
 * parlay pays 1 / P(all legs win). With no correlation it is exactly the plain
 * parlay product.
 *
 * The correlations are estimates. The QB to top receiver (+0.55) and passing
 * to game total (+0.43) figures are published NFL measurements; the rest are
 * judgement and should be tuned as results come in. They live in one table.
 */

/**
 * American odds as decimal. Not imported from ./odds, which imports this
 * module.
 */
const americanToDecimal = (american: number) =>
  american > 0 ? 1 + american / 100 : 1 + 100 / -american;

/** What pricing needs to know about a leg. */
export type CorrelatedLeg = {
  priceAmerican: number;
  /** Legs without a game are priced as independent. */
  gameId?: string;
  market?: string;
  /** A team's full name, Over, Under or Yes. */
  selection?: string;
  playerName?: string | null;
  /** The player's team's full name, if known. */
  playerTeam?: string | null;
};

/** The quantity behind a leg, before the side picked. */
type Kind =
  | 'team' // a team's result: moneyline or spread
  | 'total' // points in the game
  | 'pass' // passing yards or touchdowns
  | 'int' // interceptions thrown
  | 'rush' // rushing yards
  | 'rec' // receiving yards or receptions
  | 'rushrec' // rushing and receiving yards
  | 'td' // touchdowns scored, anytime or first
  | 'sack' // a defender's sacks
  | 'kick' // field goals
  | 'other';

const KIND: Record<string, Kind> = {
  h2h: 'team',
  spreads: 'team',
  totals: 'total',
  player_pass_yds: 'pass',
  player_pass_tds: 'pass',
  player_pass_interceptions: 'int',
  player_rush_yds: 'rush',
  player_rush_yds_alternate: 'rush',
  player_rush_reception_yds: 'rushrec',
  player_reception_yds: 'rec',
  player_reception_yds_alternate: 'rec',
  player_receptions: 'rec',
  player_anytime_td: 'td',
  player_tds_over: 'td',
  player_1st_td: 'td',
  player_sacks: 'sack',
  player_field_goals: 'kick',
};

/** How a player's quantity moves with the game's total points. */
const WITH_TOTAL: Record<Kind, number> = {
  team: 0,
  total: 1,
  pass: 0.43,
  int: 0.05,
  rush: 0.15,
  rec: 0.35,
  rushrec: 0.25,
  td: 0.35,
  sack: -0.1,
  kick: 0.2,
  other: 0,
};

/** How a player's quantity moves with his own team's result. */
const WITH_OWN_TEAM: Record<Kind, number> = {
  team: 1,
  total: 0,
  pass: 0,
  int: -0.2,
  rush: 0.25,
  rec: 0.05,
  rushrec: 0.15,
  td: 0.25,
  sack: 0.2,
  kick: 0.15,
  other: 0,
};

type PairTable = Partial<Record<Kind, Partial<Record<Kind, number>>>>;

/** One player's two quantities, e.g. receiving yards and receptions. */
const SAME_PLAYER: PairTable = {
  pass: { pass: 0.6, int: 0.2, td: 0.3, rush: 0.05 },
  rush: { rush: 0.85, rushrec: 0.8, rec: 0.1, td: 0.4 },
  rec: { rec: 0.6, rushrec: 0.6, td: 0.4 },
  rushrec: { rushrec: 0.85, td: 0.45 },
  td: { td: 0.5 },
  sack: { sack: 0.8 },
  kick: { kick: 0.8 },
};

/** Two players on one team. */
const TEAMMATES: PairTable = {
  pass: { rec: 0.55, rushrec: 0.35, td: 0.3, rush: -0.1 },
  rush: { rush: -0.15, rec: -0.05, td: 0.15 },
  rec: { rec: 0.05, td: 0.1 },
  td: { td: 0.1 },
  kick: { td: -0.1 },
};

/** Two players on opposite teams. */
const OPPONENTS: PairTable = {
  pass: { pass: 0.2, rec: 0.15, sack: -0.15, int: 0.05 },
  rec: { rec: 0.1 },
  rush: { rush: -0.1 },
  td: { td: 0.1 },
};

/** Two players whose teams are not known: only what any two share. */
const UNKNOWN_TEAMS = 0.05;

const lookup = (table: PairTable, a: Kind, b: Kind) =>
  table[a]?.[b] ?? table[b]?.[a];

const kindOf = (leg: CorrelatedLeg): Kind =>
  (leg.market && KIND[leg.market]) || 'other';

/** +1 when the leg wins on more of its quantity, -1 when on less. */
function direction(leg: CorrelatedLeg): 1 | -1 {
  if (kindOf(leg) === 'team') return 1;
  return leg.selection === 'Under' || leg.selection === 'No' ? -1 : 1;
}

/** The team a leg's quantity belongs to, or null when unknown or none. */
function teamOf(leg: CorrelatedLeg): string | null {
  if (kindOf(leg) === 'team') return leg.selection ?? null;
  return leg.playerTeam ?? null;
}

/**
 * How two legs of one game move together, as the correlation between their
 * underlying quantities, signed by the sides picked.
 */
export function legCorrelation(a: CorrelatedLeg, b: CorrelatedLeg): number {
  const ka = kindOf(a);
  const kb = kindOf(b);
  return quantityCorrelation(a, ka, b, kb) * direction(a) * direction(b);
}

function quantityCorrelation(
  a: CorrelatedLeg,
  ka: Kind,
  b: CorrelatedLeg,
  kb: Kind,
): number {
  if (ka === 'other' || kb === 'other') return 0;
  if (ka === 'total' && kb === 'total') return 1;
  if (ka === 'total') return WITH_TOTAL[kb];
  if (kb === 'total') return WITH_TOTAL[ka];

  const ta = teamOf(a);
  const tb = teamOf(b);

  if (ka === 'team' || kb === 'team') {
    // A moneyline and a spread on one team pull together. On opposite teams,
    // an underdog's points with the favourite's moneyline, they pull apart:
    // both win only on a narrow win for the favourite.
    if (ka === 'team' && kb === 'team') return ta === tb ? 0.9 : -0.9;
    const [team, player, kind] = ka === 'team' ? [ta, tb, kb] : [tb, ta, ka];
    if (!player) return 0;
    return player === team ? WITH_OWN_TEAM[kind] : -WITH_OWN_TEAM[kind];
  }

  if (a.playerName && a.playerName === b.playerName) {
    return lookup(SAME_PLAYER, ka, kb) ?? 0.3;
  }
  if (!ta || !tb) return UNKNOWN_TEAMS;
  return lookup(ta === tb ? TEAMMATES : OPPONENTS, ka, kb) ?? UNKNOWN_TEAMS;
}

/** The decimal odds the parlay pays, priced game by game. */
export function correlatedDecimalOdds(legs: CorrelatedLeg[]): number {
  const games = new Map<string, CorrelatedLeg[]>();
  let probability = 1;
  for (const leg of legs) {
    if (!leg.gameId) {
      probability /= americanToDecimal(leg.priceAmerican);
      continue;
    }
    games.set(leg.gameId, [...(games.get(leg.gameId) ?? []), leg]);
  }
  for (const gameLegs of games.values()) {
    probability *= jointProbability(gameLegs);
  }
  return 1 / probability;
}

/** Whether any two legs share a game, so the price is not a plain product. */
export function hasSameGameLegs(legs: CorrelatedLeg[]): boolean {
  const seen = new Set<string>();
  return legs.some(leg => {
    if (!leg.gameId) return false;
    if (seen.has(leg.gameId)) return true;
    seen.add(leg.gameId);
    return false;
  });
}

/** P(every leg of one game wins), from their prices and correlations. */
function jointProbability(unordered: CorrelatedLeg[]): number {
  // The lattice's answer shifts slightly with the order of the legs, and the
  // slip lists them in the order picked while saving reads the database's, so
  // they are put in one order first.
  const key = (leg: CorrelatedLeg) =>
    [leg.market, leg.selection, leg.playerName, leg.priceAmerican].join('|');
  const legs = [...unordered].sort((a, b) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0,
  );
  const p = legs.map(leg => 1 / americanToDecimal(leg.priceAmerican));
  if (legs.length === 1) return p[0];

  const corr = legs.map((a, i) =>
    legs.map((b, j) => (i === j ? 1 : legCorrelation(a, b))),
  );
  return mvnCdf(
    p.map(prob => normalQuantile(prob)),
    corr,
  );
}

/**
 * P(X_i <= b_i for every i) for a standard normal vector with correlation
 * `corr`, by Genz's separation of variables over a fixed lattice. The lattice
 * makes the answer the same on every machine, so the slip and the server agree
 * to the last digit.
 */
export function mvnCdf(b: number[], corr: number[][]): number {
  const n = b.length;
  const L = cholesky(corr);
  const POINTS = 4096;
  // Richtmyer lattice: fractional parts of k * sqrt(prime).
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53];
  const alphas = primes.slice(0, n).map(Math.sqrt);

  const e1 = normalCdf(b[0] / L[0][0]);
  let total = 0;
  const y = new Array<number>(n).fill(0);
  for (let k = 1; k <= POINTS; k++) {
    let e = e1;
    let f = e1;
    for (let i = 1; i < n; i++) {
      const lattice = (k * alphas[i - 1]) % 1;
      // A symmetric "baker's" fold smooths the lattice's edges.
      const w = 1 - Math.abs(2 * lattice - 1);
      y[i - 1] = normalQuantile(clamp(w * e));
      let s = 0;
      for (let j = 0; j < i; j++) s += L[i][j] * y[j];
      e = normalCdf((b[i] - s) / L[i][i]);
      f *= e;
    }
    total += f;
  }
  return total / POINTS;
}

const clamp = (x: number) => Math.min(Math.max(x, 1e-15), 1 - 1e-15);

/**
 * The lower Cholesky factor. Correlations from a table need not be a valid
 * matrix together; when one is not, the off-diagonal terms are shrunk toward
 * independence until it is.
 */
function cholesky(corr: number[][]): number[][] {
  for (let shrink = 1; shrink > 0; shrink -= 0.05) {
    const L = tryCholesky(
      corr.map((row, i) => row.map((c, j) => (i === j ? 1 : c * shrink))),
    );
    if (L) return L;
  }
  return corr.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
}

function tryCholesky(a: number[][]): number[][] | null {
  const n = a.length;
  const L = a.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = a[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        if (sum <= 1e-6) return null;
        L[i][i] = Math.sqrt(sum);
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  return L;
}

/** The standard normal CDF, accurate in the tails where long odds live. */
export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

/** Numerical Recipes' erfc, fractional error under 1.2e-7 everywhere. */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Acklam's inverse normal CDF, relative error under 1.2e-9. */
export function normalQuantile(p: number): number {
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p > 1 - low) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
      q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}
