# Parlay Challenge — Plan

Working name. A new side game: each week a member builds up to three parlays
from lines on offer, and the standings rank the longest odds that hit. A parlay
that misses scores nothing, however long it was.

Launch target: the 2026 NFL playoffs (Wild Card weekend, around 9 January 2027).
From 2027 it runs for the regular season only.

The markets came as a Python script against The Odds API. It is now the
TypeScript client in `app/libs/parlay/` and is not kept in the repo; see
[Markets](#markets). The market list can change without a schema change.

## Decisions

Agreed on 15 December 2026.

| Question                   | Decision                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Parlays per week           | 3, each in its own slot. Super Bowl week (week 22) allows 1. The same bets cannot be saved twice in a week, in any order or at another price                                                                             |
| What a parlay scores       | Its odds if every leg wins, nothing if any leg loses                                                                                                                                                                     |
| Ranking                    | Each hit is its own row, longest odds first, so one member can hold several places. Equal odds go by most legs, then by the member's most hits on that board; if all are equal they share a rank, the earlier week first |
| Regular season vs playoffs | One board a season: the playoffs in 2026, the regular season from 2027. A season with both would have two boards, with a switch between them on the standings                                                            |
| Legs                       | At least 3, at most 15. The cap may go later                                                                                                                                                                             |
| Locking                    | A parlay locks at the kickoff of its earliest leg and then cannot be edited. New parlays can be built until the week's last game locks                                                                                   |
| Odds                       | Fixed at the price shown when the parlay is saved. Legs from one game are priced as a same-game parlay (see below)                                                                                                       |
| Push or void leg           | Drops out; the parlay is paid at the odds of the legs left. All legs out: the parlay is void and scores nothing                                                                                                          |
| Opposite sides             | A parlay holds one line per group. Both teams of a game can be on it unless the legs cannot both win: one team's moneyline with the other giving points                                                                  |
| Visibility                 | Others see a parlay once it locks; the week page counts those still hidden                                                                                                                                               |
| Missed weeks               | No penalty, and no extra parlays later to make up for them                                                                                                                                                               |
| Hand settling              | None. Every market settles from the final score or Sleeper stats                                                                                                                                                         |
| Bookmaker                  | DraftKings, as the Spread Pool uses                                                                                                                                                                                      |

The playoffs were dropped from 2027 on 17 December 2026, and may return if
members ask for them. The code for them stays. To bring them back for a season,
add its year to `PLAYOFF_SEASONS` in `app/libs/parlay/launch.ts`; `parlayBoards`
there says which boards a season has, and everything else reads it.

### Same-game pricing

DraftKings prices same-game parlays on its servers with a model it does not
publish, so there is no formula to copy. `app/libs/parlay/correlation.ts` uses
the approach the public write-ups describe books using: a Gaussian copula.

- Each leg's chance is its implied probability from its price.
- Legs from one game get a correlation from a table by kind of bet and how the
  players relate (same player, teammates, opponents, the game total). The
  anchors are published figures: a QB's passing yards and his top receiver's
  yards about +0.55, passing yards and the game total about +0.43.
- The chance all of a game's legs win is a multivariate normal probability
  (Genz's method on a fixed lattice, so the same slip always prices the same).
  Payout is one over that chance, multiplied across games.
- Legs from different games, or uncorrelated legs, come out at exactly the plain
  product. A player whose team is unknown gets a near-zero correlation.

The table values are estimates and can be tuned in one place. Sources: Wizard of
Odds, "Same-game parlays: the mathematics of correlation"; Sharp Bets Club, "The
mathematics of same-game parlays"; The Wager Theorem, "How sportsbooks price
same-game parlays"; statz.ai on NFL same-game correlation; ETParlays' NFL prop
correlation index.

## Rules of play

1. Lines for the week appear when the week opens.
2. A member builds up to three parlays from them (one in Super Bowl week), each
   of 3 to 15 legs.
3. Each parlay locks at its first kickoff. Until then it can be edited or
   cleared, and its odds are the prices when it was last saved.
4. Once every game on a parlay is complete, it is graded: hit, missed, or void.
5. Standings list every hit by its odds, regular season and playoffs apart.

## Pages

Same shape as every other game (`gameTabs`): Overview, Standings, My Entries,
Rules, History, under `/games/parlay-challenge`.

| Page         | URL                                             | What it shows                                                                                        |
| ------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Overview     | `/games/parlay-challenge`                       | This week's status and your parlays; the current board's top ten hits                                |
| Standings    | `/games/parlay-challenge/standings/:year`       | The season's board; with two, `/:year?board=playoffs` is the playoffs board                          |
| Week results | `/games/parlay-challenge/standings/:year/:week` | Every locked parlay of the week as a card, hits first                                                |
| My Entries   | `/games/parlay-challenge/entries`               | The weeks, as the other games list them (`EntryWeeks`)                                               |
| Entry        | `/games/parlay-challenge/entries/:id`           | Games and their lines on the left, the slip with three tabs on the right; under the games on a phone |
| Rules        | `/games/parlay-challenge/rules`                 | The rules above                                                                                      |
| Admin        | `/admin/parlay-challenge`                       | Open a week, refresh lines, grade a week, void a line                                                |

Postseason weeks are named, not numbered, on the page: Wild Card, Divisional,
Conference, Super Bowl.

### Profile

Members who have a graded parlay get a **Parlay** tab on their profile
(`/u/:handle/parlay`): their longest hit, their hit rate against the field's,
the average odds of their parlays and legs, their leg record, a row per season,
legs won by bet type, the players and teams they back most, and their parlays as
cards. Only graded parlays count, so an open week shows nowhere, and only weeks
the season has (`parlayWeekRuns`). Every season reads the same, whichever board
it was played on.

The standings rank hits, so a season gives a member two places, both from
`memberPlaces` over `hitLeaderboard`:

- **Finish**: their place among the members who hit, ranked by their best hits.
  Members whose best hits share a rank share a finish. It decides the champion,
  titles and top 3s.
- **Hit rank**: their best hit's row on the standings page, out of every hit. It
  is shown, and decides nothing.

A member whose best hit is the 4th longest, behind three by one other member,
finishes 2nd with a hit rank of 4th.

The one badge is **Parlay Challenge Champion** (`parlay-champion`, 🎰): rank 1
once a season is over, one star per season, shared by hits level on every
tiebreaker. A season is over when every open week is scored and its last board
has played its last week, week 17 or the Super Bowl (`parlaySeasonOver`). The
season state is not used, as it ignores the postseason.

### Dashboard

The dashboard's Games section, and the member's panel on the Games page, get a
Parlay Challenge row as the other weekly games do. This Week's Entry links to
the open week until the member has a parlay in it, and reads Not Open Yet
between weeks unless no week follows (`parlayWeekRuns`). Season Standing is the
member's **finish** with their longest hit, "2nd (+1,250)", from the same hits
the profile ranks. Last Week ranks the newest scored week's hits alone the same
way, or reads No Hits when every parlay they had in it missed, even before their
first hit.

### Visuals

The pieces are built as components with Storybook stories under **Games / Parlay
Challenge** (`npm run storybook`):

- **Entry Page**: the whole entry screen, interactive, built from the two below.
- **Game Lines**: one game's spread, moneyline and total as buttons, with player
  props folded underneath. Locked at kickoff.
- **Slip**: the three parlays as tabs, the legs on the open one, the combined
  odds, and when it locks.
- **Parlay Card**: a saved parlay leg by leg, live, hit, missed or with a push.
- **Standings**: the hit table, regular season and playoffs.

## Data model

New tables, prefixed `Parlay` like the other games' tables. Lines are shared by
every member and graded once; a member's parlay only points at them.

The schema is in `prisma/schema.prisma` (migration
`20261215202952_add_parlay_challenge`): `ParlayWeek`, `ParlayLine`, `Parlay` and
`ParlayLeg`, with `ParlayLegResult` and `ParlayResult` enums.

As built, it differs from the first proposal in two ways:

- **No phase column.** A week is a year and a week number, like every other
  game. Playoff rounds continue the numbering: weeks 19 to 22 are Wild Card to
  the Super Bowl. The automation runs them for this game alone (see Automation),
  and a separate playoff leaderboard is drawn from weeks over 18.
- **Lines store their labels.** `label` ("DAL -8.5") and `groupLabel` ("Spread")
  are written when the line is, so a saved parlay reads the same after the
  week's board has moved on.

Plus the back-relations: `parlays Parlay[]` on `User`,
`parlayLines ParlayLine[]` on `NFLGame` and `Player`.

Why this shape:

- **Standings are a query**, not a stored table: the year's `WON` parlays, split
  at week 19, so the ranking can change without a backfill.
- **Results live on the line**, so a game is graded once for everyone, and a
  push regrades every parlay holding it.
- **Withdrawn, not deleted**, so a parlay never loses a leg because the line
  moved after it was saved.
- **No `isLocked` column.** `locksAt` against the clock says it, as kickoff does
  for the other games.

## Playoff games

This applies only to seasons with playoffs, which so far is 2026.

Postseason games are synced from Sleeper like the regular season, and stored as
weeks 19 to 22 so they line up with the parlay weeks. Sleeper numbers them as
its `post` weeks 1 to 4; `app/utils/nfl-weeks.ts` translates at the API boundary
(`getNflScores`, `getWeeklyStats`) and nowhere else.

- Sleeper lists placeholders ("TBD", "NFC Divisional (win)") until a round's
  matchups are set. Their teams match no NFL team, so they are never stored.
- Every "current week" the other games use (`getCurrentNflWeek`, the live score
  sync's games in progress, the season state) reads weeks 1 to 18 only, so the
  postseason changes nothing for them.
- No schema change: the week number says regular season or postseason.

The automation opens and scores each round (see Automation). When it cannot, or
to run a round by hand on the admin page:

1. **Create Week** with the round picked (the first week still to play is the
   default).
2. **Update Lines** syncs the round's games from Sleeper first. Until the
   bracket is set it says Sleeper has no games and spends no credits.
3. **Open Week**, then **Score Week** after the last game. Props settle from
   Sleeper's postseason stats.

Checked against the real 2025 postseason: weeks 19 to 22 synced as 6, 4, 2 and 1
games, and a Wild Card parlay scored entirely from Sleeper.

### The postseason replay

`app/libs/side-games/parlay-postseason.test.ts` replays the whole 2025
postseason against the test database, round by round, through the real admin and
entry actions: create the week, fetch lines, open it, members save, score it.
Sleeper answers from a recording of the real postseason
(`app/libs/parlay/__fixtures__/postseason-2025.ts`), and The Odds API from a
made-up board whose numbers are fixed so each bet settles a known way
(`postseason-board.ts`): spreads of 3 for a real push (Denver by 3), sacks at
1.5 for a real half-sack push, and a backup who never plays for a void. Nothing
reaches the network.

To refresh the recording, fetch Sleeper's `post` schedule and stats for weeks 1
to 4 again and keep each game's quarterbacks, top receiver and rusher, first
scorer and top pass rusher; `postseason-fixture.test.ts` checks the result.

## Markets

Seventeen markets, all from DraftKings, catalogued in
`app/libs/parlay/markets.ts`:

| Tab        | Markets                                                     | Settled from                      |
| ---------- | ----------------------------------------------------------- | --------------------------------- |
| Game lines | Moneyline, spread, total                                    | Final score in `NFLGame`          |
| Touchdowns | Anytime scorer, 2+ and 3+ touchdowns                        | Sleeper weekly stats              |
| Touchdowns | First touchdown scorer                                      | Sleeper `first_td`                |
| Passing    | Passing yards, passing touchdowns, interceptions thrown     | Sleeper weekly stats              |
| Rushing    | Rushing yards and its alternates, rushing + receiving yards | Sleeper weekly stats              |
| Receiving  | Receiving yards and its alternates, receptions              | Sleeper weekly stats              |
| Defense    | Sacks                                                       | Sleeper `idp_sack` (halves count) |
| Kicking    | Field goals made                                            | Sleeper weekly stats              |

Sacks and field goals came back empty in the sample pull, so they may rarely
appear.

### One bet, many prices

Lines that settle on the same thing are one **group**, and a parlay holds one
line per group. Picking another line in the group swaps it:

- Both sides of a game line.
- A player's main line and its alternates on the same stat: Over 80.5 and 100+
  receiving yards for CeeDee Lamb are one group.
- A player's anytime, 2+ and 3+ touchdown lines.
- Every first scorer in a game, since only one can score first.

DraftKings repeats the main line inside its alternate ladder at a slightly
different price; the repeat is dropped so the same bet never shows twice.

### Settling

`app/libs/parlay/settle.ts`, as DraftKings settles:

- Over and under push on the exact number; a moneyline on a tie pushes.
- A player with no stat line for the week did not play: the leg is void.
- A touchdown is any the player scores himself, including returns and defensive
  scores; one he throws is not. Sleeper's `anytime_tds` counts them for a
  player; returns (`st_td`) and defensive scores (`idp_def_td`) are filed apart
  from rushing and receiving, which is how Rashid Shaheed's 2025 Divisional kick
  return was first missed. A D/ST line ("Dallas Cowboys D/ST") counts `def_td`
  and `def_st_td`.
- Odds API names match Sleeper's through `playerNameKey` ("Brian Thomas Jr" is
  "Brian Thomas"). A prop whose name matches no player on either team is not
  linked to a player and waits; see Automation.
- Sleeper's weekly stats carry `first_td` (one player per game) and `idp_sack`
  for defenders, so first scorer and sacks settle like any other prop. A half
  sack on a 0.5 line pushes.

Postseason stats come from Sleeper's `post` path (see Playoff games).

### Fetching and credits

`fetchParlayOdds` in `app/libs/parlay/odds-api.server.ts` changes the script in
three ways:

- **Only the week.** The script pulled every upcoming event; this asks for the
  kickoff window, so later weeks cost nothing.
- **One game failing does not sink the week.** A game whose props fail keeps its
  game lines and is reported.
- **Credits are counted** from the API's headers and returned, for the admin
  page and alerts.
- **Game lines are shared with the Spread Pool.** One call to `/odds` returns
  DraftKings' moneylines, spreads and totals for the week, and is stored in
  `NflWeekGameOdds` (`app/libs/side-games/game-odds.server.ts`). Whichever game
  asks first pays the 3 credits; the other reads the stored copy for nothing
  while it is under six hours old and has a spread on every game still to play.
  Props are the Parlay Challenge's alone.

It reads the key from `SPREADS_API_KEY`, the variable the Spread Pool already
uses. The key in the script is a different one: whichever plan pays for the
props should be the one in production `.env`, and the key never goes in code.

Each fetch costs about 3 credits for game lines plus up to one per prop market
returned for each game: about 90 for a six-game Wild Card weekend, about 225 for
a full regular season week. DraftKings posts props only a few days out (games
ten days away had none in the sample), so lines are fetched the morning the week
opens.

As built, credits are spent in three places only:

- **The Tuesday opener**, for the whole board.
- **Capped retries.** At most four attempts per week: the first, then up to
  three more, one per six-hour run, each asking only for the games and props
  still missing. The cap means a fault cannot spend the month's credits by
  repeating every six hours. A week still not open after the last attempt is the
  admin's to finish with the button below.
- **The admin button.** _Update Lines_ fetches every game still to play, game
  lines and props, and adds what the board lacks. It confirms first with the
  week's estimate (3 credits plus about 12 a game) and reports what it spent,
  what is left, and why any game's props failed. A moved price is withdrawn and
  added as a new line, so saved parlays keep the odds they were saved at. It
  does not call the API for a week whose games have all kicked off, and such a
  week cannot be created.

An open week is never refreshed on its own. The daily refresh first proposed
here was left out to save credits; add it only if moved lines turn out to
matter.

## Automation

`parlayChallengeOpener` and `parlayChallengeScorer` sit in the `OPENING_GAMES`
and `SCORING_GAMES` lists of `app/libs/side-games/sync.server.ts`. Which weeks
they touch is `parlayWeekRuns` in `app/libs/parlay/launch.ts`:

- **2026:** the playoffs only, weeks 19 to 22. The game launches at Wild Card,
  so no 2026 regular-season week is ever created on its own. These are played in
  January and February 2027, but the year is the season's, so the 2026 season
  must stay the current one until the Super Bowl is scored.
- **From 2027:** weeks 1 to 17, as the other side games (ADR 0001). The game has
  no week 18 (`parlayHasWeek`), so the admin page neither offers nor creates
  one. There are no playoffs, so no later round is synced, opened or scored, and
  none can be created by hand.

- **Opening** at 8am Eastern on the Tuesday before the first kickoff, with game
  lines and props. The week is written as a closed, automation-owned week, and
  the attempt counted (`openAttempts`), before the Odds API call, so a run that
  dies mid-call still uses its attempt. If the call fails, or a game has no
  lines, the week keeps what it got and the next run (six hours on) tries again,
  asking only for what is missing. After the fourth attempt fails it posts one
  admin alert saying it will not try again, and leaves the week to an admin
  (Update Lines, then Open Week). Later runs make no odds call for that week;
  they only re-post the alert if Discord was down. An admin-owned week is never
  fetched.
- **Playoff opening** is for this game alone. `getCurrentNflWeek` stays on 18
  through the playoffs, so the coming round is found from Sleeper: each round
  after week 18 is synced in turn, a round already kicked off is passed over,
  and the first with a game to play is the coming one. A round opens only once
  Sleeper has every one of its games (6, 4, 2, 1); until then its matchups are
  "TBD", never stored, and the run waits with no odds call. A Divisional round
  set only after Monday night opens on a later run that Tuesday. If a round is
  still short at 8am Eastern on the Wednesday after the round before, one admin
  alert says so (`bracketAlertedAt`). It makes no odds call and uses no attempt.
- **Scoring** on Monday night once every game is complete. A game Sleeper no
  longer lists, a day past its kickoff, does not hold the week: its lines move
  to a reissued game of the same teams if there is one, and otherwise void. Game
  lines settle from the final score, props from Sleeper stats; no Odds API call.
  Through the playoffs every round is asked, for this game alone; the scorer
  skips a round that does not exist, is not open, or is scored. A parlay waiting
  on a line the stats cannot settle (a player whose name matched nobody) keeps
  the week unscored. An admin settles it on the week's admin page, then presses
  Score; this should be rare.
- A week that never opened is not scored, since nothing could be entered.

Running into the playoffs is an exception to ADR 0001 for this game only: the
cap exists to match the fantasy season, and this game does not follow it.

## Open questions

All eight first-round questions are answered in [Decisions](#decisions).
