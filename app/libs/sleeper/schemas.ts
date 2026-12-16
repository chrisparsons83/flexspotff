import z from 'zod';

/**
 * Every Sleeper payload shape we parse, in one place.
 *
 * These used to live in four: `app/utils/types.ts`, inline blocks at the top of
 * both sync libs, and copy-pasted stat schemas in two admin routes. The
 * duplicates had quietly drifted apart - see `sleeperMatchupJson` below.
 */

export const sleeperTeamJson = z.array(
  z.object({
    league_id: z.string(),
    roster_id: z.number(),
    owner_id: z.string().nullable(),
    settings: z.object({
      wins: z.number(),
      losses: z.number(),
      ties: z.number(),
      total_moves: z.number(),
      waiver_budget_used: z.number(),
      fpts: z.number().optional(),
      fpts_decimal: z.number().optional(),
      fpts_against: z.number().optional(),
      fpts_against_decimal: z.number().optional(),
    }),
    metadata: z
      .object({
        streak: z.string().optional(),
        record: z.string().optional(),
      })
      .nullable(),
  }),
);
export type SleeperTeamJson = z.infer<typeof sleeperTeamJson>;

/**
 * Every setting Sleeper holds on a roster, with no key stripped, since locking a
 * roster sends all of them back.
 */
export const sleeperRosterSettingsJson = z.array(
  z.object({
    roster_id: z.number(),
    settings: z.record(z.unknown()).nullable(),
  }),
);

export const sleeperDraftJson = z.object({
  status: z.string(),
  season: z.string(),
  start_time: z.number().nullable(),
  draft_order: z.record(z.number()).nullable(),
});
export type SleeperDraftJson = z.infer<typeof sleeperDraftJson>;

// The /league/:id/users endpoint is how we find out what a Sleeper owner ID is
// actually called, since we only ever store the ID on Team.
export const sleeperLeagueUsersJson = z.array(
  z.object({
    user_id: z.string(),
    username: z.string().nullish(),
    display_name: z.string().nullish(),
    metadata: z
      .object({
        team_name: z.string().nullish(),
      })
      .nullish(),
  }),
);
export type SleeperLeagueUsersJson = z.infer<typeof sleeperLeagueUsersJson>;

/** One account by ID. Sleeper answers null for an ID it does not know. */
export const sleeperUserJson = z
  .object({
    user_id: z.string(),
    username: z.string().nullish(),
    display_name: z.string().nullish(),
  })
  .nullable();

/**
 * Shared by the main-league and D12 add-league flows. Only `name` is
 * guaranteed: a league whose draft hasn't been created yet has no draft_id, and
 * the add-league flows read neither the roster shape nor the settings. Callers
 * that need any of the rest check for themselves rather than failing everyone
 * here with a ZodError.
 */
export const sleeperLeagueInfoJson = z.object({
  name: z.string(),
  season: z.string().nullish(),
  // Guillotine leagues read these to tell a finished season from a live one.
  status: z.string().nullish(),
  total_rosters: z.number().nullish(),
  scoring_settings: z.record(z.number()).nullish(),
  draft_id: z.string().nullish(),
  // "nfl" for a fantasy league, "pickem:nfl" for a pick'em pool such as
  // survivor.
  sport: z.string().nullish(),
  // The D12 leagues are best ball, which changes how a week is scored - see
  // app/libs/sleeper/best-ball.ts. Nullish because the main-league flows share
  // this schema and read neither.
  roster_positions: z.array(z.string()).nullish(),
  settings: z
    .object({
      best_ball: z.number().nullish(),
      // First week of the playoffs. Only Sleeper knows it, and it is what
      // league-sync records on the League row.
      playoff_week_start: z.number().nullish(),
      // 3 is Sleeper's own guillotine league type. See docs/guillotine/plan.md.
      type: z.number().nullish(),
      // The last week Sleeper has finished scoring.
      last_scored_leg: z.number().nullish(),
      // Each team's FAAB budget.
      waiver_budget: z.number().nullish(),
      // A pick'em pool's game: 1 is survivor. See docs/survivor/plan.md.
      pickem_type: z.number().nullish(),
    })
    .nullish(),
});
export type SleeperLeagueInfoJson = z.infer<typeof sleeperLeagueInfoJson>;

/**
 * One matchup schema for both the main leagues and D12.
 *
 * The two previous copies disagreed on nullability: the leagues one declared
 * `points: z.number()` and `starters_points: z.array(z.number())`, so a roster
 * Sleeper hadn't scored yet would throw and abort the whole week's sync. The
 * permissive shape is the correct one, so it's what survives here.
 */
export const sleeperMatchupJson = z.array(
  z.object({
    roster_id: z.number(),
    points: z.number().nullable(),
    matchup_id: z.number().nullable(),
    starters: z.array(z.string().nullable()).nullable(),
    starters_points: z.array(z.number().nullable()).nullable(),
    // The whole roster's points, not just the starters'. Best-ball leagues are
    // scored off this rather than off `points`, which only ever sums the frozen
    // `starters` array.
    players_points: z.record(z.number().nullable()).nullish(),
    // The whole roster that week. Guillotine leagues read it to see which
    // rosters had been emptied by a chop.
    players: z.array(z.string()).nullish(),
  }),
);
export type SleeperMatchupJson = z.infer<typeof sleeperMatchupJson>;

export const sleeperRosterOwnersJson = z.array(
  z.object({
    roster_id: z.number(),
    owner_id: z.string().nullable(),
  }),
);
export type SleeperRosterOwnersJson = z.infer<typeof sleeperRosterOwnersJson>;

/**
 * Rosters as a guillotine league needs them. A chopped roster is emptied and
 * locked; in Sleeper's own guillotine format it also carries `eliminated`, the
 * week it was chopped.
 */
export const sleeperGuillotineRostersJson = z.array(
  z.object({
    roster_id: z.number(),
    owner_id: z.string().nullable(),
    players: z.array(z.string()).nullish(),
    // The lineup as it stands now. Sleeper only copies an untouched lineup
    // into a week's matchup once that week starts, so until then this is the
    // only place it can be read.
    starters: z.array(z.string().nullable()).nullish(),
    settings: z
      .object({
        eliminated: z.number().nullish(),
        waiver_budget_used: z.number().nullish(),
      })
      .nullish(),
  }),
);
export type SleeperGuillotineRostersJson = z.infer<
  typeof sleeperGuillotineRostersJson
>;

/**
 * Rosters in a survivor pool. Everything about an entry lives in its metadata,
 * which changed shape between 2024 and 2025 - see readSleeperEntry in
 * app/libs/survivor/standings.ts.
 */
export const sleeperSurvivorRostersJson = z.array(
  z.object({
    roster_id: z.number(),
    owner_id: z.string().nullable(),
    metadata: z
      .object({
        is_eliminated: z.string().nullish(),
        lost_leg_ids: z.array(z.string()).nullish(),
        eliminated_leg_id: z.string().nullish(),
        previous_picks: z.record(z.array(z.string()).nullable()).nullish(),
        points_by_leg: z.record(z.number().nullable()).nullish(),
      })
      .nullish(),
  }),
);
export type SleeperSurvivorRostersJson = z.infer<
  typeof sleeperSurvivorRostersJson
>;

export const sleeperAdpJson = z.array(
  z.object({
    round: z.number(),
    roster_id: z.number(),
    player_id: z.string(),
    picked_by: z.string().nullable(),
    pick_no: z.number(),
  }),
);
export type SleeperAdpJson = z.infer<typeof sleeperAdpJson>;

export const sleeperDraftListJson = z.array(
  z.object({
    draft_id: z.string(),
    status: z.string(),
    // Sleeper owner ID -> draft slot. Guillotine leagues read each team's
    // slot from here, since a traded first-round pick breaks reading it off
    // the picks.
    draft_order: z.record(z.number()).nullish(),
    // Draft slot -> roster ID. Not always the slot of the roster's owner: the
    // 2022 and 2023 manual leagues handed rosters out in a different order.
    slot_to_roster_id: z.record(z.number().nullable()).nullish(),
  }),
);
export type SleeperDraftListJson = z.infer<typeof sleeperDraftListJson>;

export const sleeperDraftPicksJson = z.array(
  z.object({
    player_id: z.string(),
    pick_no: z.number(),
    roster_id: z.number(),
  }),
);
export type SleeperDraftPicksJson = z.infer<typeof sleeperDraftPicksJson>;

/**
 * Picks as best ball needs them: who drafted whom, and the player as Sleeper
 * recorded him at the pick. Positions come from here rather than our player
 * table, so a pick reads the way the CPU took it.
 */
export const sleeperBestBallDraftPicksJson = z.array(
  z.object({
    pick_no: z.number(),
    round: z.number(),
    draft_slot: z.number(),
    roster_id: z.number(),
    player_id: z.string(),
    picked_by: z.string().nullish(),
    metadata: z
      .object({
        first_name: z.string().nullish(),
        last_name: z.string().nullish(),
        position: z.string().nullish(),
        team: z.string().nullish(),
      })
      .nullish(),
  }),
);
export type SleeperBestBallDraftPicksJson = z.infer<
  typeof sleeperBestBallDraftPicksJson
>;

export const sleeperNflPlayersJson = z.record(
  z.object({
    team: z.string().nullable(),
    position: z.string().nullable(),
    player_id: z.string(),
    first_name: z.string(),
    last_name: z.string(),
    full_name: z.string().optional(),
  }),
);
export type SleeperNflPlayersJson = z.infer<typeof sleeperNflPlayersJson>;

export const sleeperNflStateJson = z.object({
  week: z.number(),
  season_type: z.string(),
  season_start_date: z.string().nullable(),
  season: z.string(),
  display_week: z.number(),
});
export type SleeperNflStateJson = z.infer<typeof sleeperNflStateJson>;

/**
 * Weekly stat lines. Every field is optional, so this single superset serves
 * both the QB streaming scorer (which reads the passing/rushing fields) and the
 * DFS survivor scorer (which also reads kicking and defense).
 */
export const sleeperStatsJson = z.record(
  z.object({
    pts_ppr: z.number().optional(),
    // Listed for the game, and played in it: a player listed who never took
    // the field has gms_active and no gp.
    gms_active: z.number().optional(),
    gp: z.number().optional(),
    pass_yd: z.number().optional(),
    pass_td: z.number().optional(),
    rush_yd: z.number().optional(),
    rush_td: z.number().optional(),
    rec_yd: z.number().optional(),
    rec_td: z.number().optional(),
    rec: z.number().optional(),
    pass_int: z.number().optional(),
    fum_lost: z.number().optional(),
    rush_2pt: z.number().optional(),
    rec_2pt: z.number().optional(),
    pass_2pt: z.number().optional(),
    off_fum_rec_td: z.number().optional(),
    punt_ret_td: z.number().optional(),
    kick_ret_td: z.number().optional(),
    pts_allow: z.number().optional(),
    yds_allow: z.number().optional(),
    def_st_td: z.number().optional(),
    int: z.number().optional(),
    fum_rec: z.number().optional(),
    safe: z.number().optional(),
    sack: z.number().optional(),
    // The player who scored the game's first touchdown; Parlay Challenge.
    first_td: z.number().optional(),
    // A defender's own sacks, halves included; Parlay Challenge.
    idp_sack: z.number().optional(),
    // Touchdowns for Parlay Challenge props. `anytime_tds` is Sleeper's own
    // count of every touchdown a player scored; `st_td` is a return and
    // `idp_def_td` a defender's score, which Sleeper keeps apart from the
    // rushing and receiving ones. A D/ST row has `def_td` for its defence's
    // scores and `def_st_td` for its returns.
    anytime_tds: z.number().optional(),
    st_td: z.number().optional(),
    idp_def_td: z.number().optional(),
    def_td: z.number().optional(),
    blk_kick: z.number().optional(),
    tkl_loss: z.number().optional(),
    fgm_0_19: z.number().optional(),
    fgm_20_29: z.number().optional(),
    fgm_30_39: z.number().optional(),
    fgm_40_49: z.number().optional(),
    fgm_50p: z.number().optional(),
    xpm: z.number().optional(),
    fgmiss: z.number().optional(),
    xpmiss: z.number().optional(),
  }),
);
export type SleeperStatsJson = z.infer<typeof sleeperStatsJson>;

/**
 * Rostership research, keyed by Sleeper player ID. Only `owned` is read, and
 * the entries are permissive because Sleeper adds fields to this one freely.
 */
export const sleeperRostershipJson = z.record(
  z.object({ owned: z.number().nullish() }).passthrough().nullable(),
);
export type SleeperRostershipJson = z.infer<typeof sleeperRostershipJson>;

/** Weekly projections, keyed by Sleeper player ID. */
export const sleeperProjectionsJson = z.record(
  z.object({ pts_half_ppr: z.number().nullish() }).passthrough().nullable(),
);
export type SleeperProjectionsJson = z.infer<typeof sleeperProjectionsJson>;

// The GraphQL scores query, which is the only NFL game feed Sleeper exposes.
export const sleeperGraphqlNflGames = z.object({
  scores: z.array(
    z.object({
      week: z.number(),
      status: z.string(),
      game_id: z.string(),
      metadata: z.object({
        home_team: z.string(),
        // Null for a game that was postponed, like DEN @ NE in 2020 week 5.
        home_score: z.number().nullish(),
        away_team: z.string(),
        away_score: z.number().nullish(),
        date_time: z.string().datetime({ offset: true }),
      }),
    }),
  ),
});
export type SleeperGraphqlNflGames = z.infer<typeof sleeperGraphqlNflGames>;

/**
 * League transactions for one week.
 *
 * `settings` is nullable because trades and free agent adds carry no bid, so
 * every `waiver_bid` read must come after the `type === 'waiver'` filter.
 *
 * `adds`/`drops` map a player key to the roster it moved to or from. The key is
 * normally a numeric Sleeper player ID, but a defense arrives as a team
 * abbreviation ("DET"), which is also how our Player table stores them.
 */
export const sleeperTransactionsJson = z.array(
  z.object({
    type: z.string(),
    status: z.string(),
    transaction_id: z.string(),
    leg: z.number(),
    creator: z.string(),
    roster_ids: z.array(z.number()),
    // A waiver claim always has both. Other types can send an object with
    // neither - the 2021 guillotine league's free agent adds do - which used
    // to fail the whole week's parse.
    settings: z
      .object({ waiver_bid: z.number().nullish(), seq: z.number().nullish() })
      .nullish(),
    metadata: z.object({ notes: z.string() }).nullish(),
    adds: z.record(z.number()).nullish(),
    drops: z.record(z.number()).nullish(),
    status_updated: z.number(),
  }),
);
export type SleeperTransactionsJson = z.infer<typeof sleeperTransactionsJson>;
export type SleeperTransaction = SleeperTransactionsJson[number];
