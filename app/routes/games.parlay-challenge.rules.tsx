import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import { Section } from '~/components/ui/section';
import { parlayBoards } from '~/libs/parlay/launch';
import { MAX_LEGS, MIN_LEGS, PARLAYS_PER_WEEK } from '~/libs/parlay/slip';
import { PHASE_LABEL, type ParlayPhase } from '~/libs/parlay/standings';
import { getCurrentSeason } from '~/models/season.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Rules' };

/** Which boards this season has, so the rules never describe one it lacks. */
export const loader = async () => {
  const season = await getCurrentSeason();
  const boards: ParlayPhase[] = season
    ? parlayBoards(season.year)
    : ['regular'];
  return typedjson({ year: season?.year ?? null, boards });
};

export default function ParlayChallengeRules() {
  const { year, boards } = useTypedLoaderData<typeof loader>();

  return (
    <Section title='Rules'>
      <div className='prose'>
        <h3>Building Parlays</h3>
        <p>
          Each week, build up to {PARLAYS_PER_WEEK} parlays using the following:
          spreads, moneylines, totals and player props. A parlay can have
          between {MIN_LEGS} and {MAX_LEGS} legs, and you cannot save the same
          parlay twice in a week.
          {boards.includes('playoffs') &&
            ' Super Bowl week has one game, so it allows one parlay.'}
        </p>
        <p>
          Legs from the same game are priced as a same-game parlay, the way a
          sportsbook does: legs that tend to win together, such as a
          quarterback's passing yards and his top receiver's yards, pay less
          than their odds multiplied, and legs that pull against each other pay
          more. The slip shows the odds you will be paid.
        </p>
        <h3>Locking</h3>
        <p>
          A parlay locks when the first game on it kicks off, and cannot be
          changed after that. You can still build parlays in your other slots
          until the last game of the week kicks off. A saved parlay keeps the
          odds it was saved at, even if the lines move later.
        </p>
        <p>
          Other members' parlays are hidden until they lock, then shown on the
          week's standings page.
        </p>
        <h3>Results</h3>
        <p>
          A parlay hits when every leg wins. A leg that pushes, or a player who
          does not play, drops out, and the parlay is paid on the legs left. A
          missed parlay scores nothing, however long it was.
        </p>
        <h3>Standings</h3>
        <p>
          The leaderboard ranks hits, not members: every parlay that hits is a
          row, ranked by its odds, so one long hit beats any number of short
          ones, and the same member can hold several places. Hits at the same
          odds are ranked by the most legs, then by the most hits their member
          has on that leaderboard; if those are equal too, they share a place.
        </p>
        {boards.includes('regular') && (
          <p>The regular season is weeks 1 to 17: there is no week 18.</p>
        )}
        {boards.length > 1 && (
          <p>
            The regular season and the playoffs have separate leaderboards: the
            standings open on the regular season's until its last game kicks
            off, then on the playoffs', and a switch above the table shows the
            other.
          </p>
        )}
        {year && boards.length === 1 && (
          <p>
            The {year} season is {PHASE_LABEL[boards[0]].toLowerCase()} only.
          </p>
        )}
        <p>
          There is no penalty for missing a week, and a missed week's parlays do
          not carry over.
        </p>
      </div>
    </Section>
  );
}
