import type { LoaderFunctionArgs } from '@remix-run/node';
import { Section } from '~/components/ui/section';
import { OMNI_RULES_YEARS } from '~/utils/constants';
import { requireNumberParam } from '~/utils/number-params';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Rules' };

export const loader = ({ params }: LoaderFunctionArgs) => {
  const year = requireNumberParam(params.year, 'No rules for that year');
  if (!OMNI_RULES_YEARS.includes(year)) {
    throw new Response('No rules for that year', { status: 404 });
  }
  return null;
};

const OmniYearRules = () => {
  return (
    <Section title='Rules'>
      <div className='prose'>
        <h3>1. Object</h3>
        <p>
          1.1. The object of Omni is to draft teams or individuals that perform
          well, either via playoffs or regular season, depending on sport, and
          score the most points over the 12-month season.
        </p>
        <h3>2. Rosters</h3>
        <p>
          2.1. In 2025, rosters will consist of 24 spots. These spots include
          the 19 sports listed below, along with 5 flex spots that can be filled
          with an entry from any sport.
        </p>
        <ul>
          <li>Aussie Rules Football</li>
          <li>Formula 1</li>
          <li>Golf - Men's</li>
          <li>Golf - Women's</li>
          <li>League of Legends World Championship</li>
          <li>Major League Baseball</li>
          <li>Major League Soccer</li>
          <li>NASCAR Cup Series</li>
          <li>National Basketball Association</li>
          <li>NCAA Basketball - D1 Men's</li>
          <li>NCAA Basketball - D1 Women's</li>
          <li>NCAA Football - FBS</li>
          <li>NCAA Lacrosse - D1 Men's</li>
          <li>National Football League</li>
          <li>National Hockey League</li>
          <li>PDC World Darts Championship</li>
          <li>Tennis - Men's</li>
          <li>Tennis - Women's</li>
          <li>UEFA Champions League</li>
        </ul>
        <p>
          2.2. All teams must draft at least one team/individual from each
          sport.
        </p>
        <h3>3. Scoring</h3>
        <p>
          3.1. While each sport has different ways of determining their top 8,
          the top 8 are awarded points as followed:
        </p>
        <ul>
          <li>1st: 80 points</li>
          <li>2nd: 50 points</li>
          <li>3rd-4th: 30 points</li>
          <li>5th-8th: 20 points</li>
        </ul>
        <p>
          3.2. In Golf and Tennis, which are scored by majors as opposed to a
          single tournament or a season-ending ranking, at each major, players
          will earn qualifying points under the following system:
        </p>
        <ul>
          <li>1st: 8 points</li>
          <li>2nd: 5 points</li>
          <li>3rd-4th: 3 points</li>
          <li>5th-8th: 2 points</li>
          <li>9th-16th: 1 points</li>
        </ul>
        <p>
          These qualifying points are not counted towards a team's total score,
          but they are used to determine placement. Once the last major of a
          season is completed, the combined points from all majors will be added
          together and that ranking will be used to award the points detailed in
          3.1.
        </p>
        <p>
          3.3. If a team not drafted by anyone finishes in a point-scoring
          position, those points are not awarded. Someone drafting the 9th place
          team in that situation still earns zero points.
        </p>
        <p>
          3.4. In sports where there is not a defined bracket for ranking and
          ties can happen, those ties between positions will have the points
          awarded equally, rounded to the nearest point. For instance, if there
          is a tie between second and third, both players will earn 40 points
          (50+30 divided equally). If 8th, 9th, and 10th are tied, each of those
          players will earn 7 points (20+0+0 divided equally, rounded to the
          nearest point). This applies to both points awarded and golf and
          tennis qualifying points, though those are rounded to the nearest
          hundredth of a point as opposed to the nearest point.
        </p>
        <p>
          3.4. The top eight in this season's sports are defined in the
          following ways:
        </p>
        <dl>
          <dt>Aussie Rules Football</dt>
          <dd>
            The final ranking is determined by the AFL final eight system. The
            Grand Final will determine 1st and 2nd, losers of the preliminary
            finals get 3rd and 4th, and the remaining teams that qualified for
            the final eight will earn the 5th-8th points.
          </dd>
          <dt>Formula 1</dt>
          <dd>
            The final ranking is determined by driver standings at the end of
            the season. Ties are not broken and are split according to 3.4.
          </dd>
          <dt>Golf - Men's</dt>
          <dd>
            The final ranking is determined by using qualifying points detailed
            under 3.2. The tournaments that will be used to score this season
            will be the following:
            <ul>
              <li>2025 Masters</li>
              <li>2025 PGA Championship</li>
              <li>2025 US Open</li>
              <li>2025 Open Championship</li>
            </ul>
          </dd>
          <dt>Golf - Women's</dt>
          <dd>
            The final ranking is determined by using qualifying points detailed
            under 3.2. The tournaments that will be used to score this season
            will be the following:
            <ul>
              <li>2025 Chevron Championship</li>
              <li>2025 Evian Championship</li>
              <li>2025 US Women's Open</li>
              <li>2025 Women's PGA Championship</li>
              <li>2025 Women's Open</li>
            </ul>
          </dd>
          <dt>League of Legends World Championship</dt>
          <dd>
            The final ranking is determined by the knockout stage of the world
            championships. The winner of the finals will be 1st, the runner-up
            will be 2nd, the losers of the semifinals will be 3rd and 4th, and
            the losers of the quarterfinals will be 5th-8th.
          </dd>
          <dt>Major League Baseball</dt>
          <dd>
            The final ranking is determined by postseason. The World Series
            determines 1st and 2nd, losing in the league championship series
            will earn you 3rd-4th points, and losing in the division series will
            earn you 5th-8th points.
          </dd>
          <dt>Major League Soccer</dt>
          <dd>
            The final ranking is determined by the Cup playoffs. The MLS Cup
            will determine 1st and 2nd, losing in the conference finals will
            earn you 3rd-4th points, and losing in the conference semifinals
            will earn you 5th-8th points.
          </dd>
          <dt>NASCAR Cup Series</dt>
          <dd>
            The final ranking is determined by the NASCAR Playoffs. The four
            cars to be eliminated in round three will be awarded quarterfinal
            points, and the four cars that make the final will be ranked
            according to their finish in the final round.
          </dd>
          <dt>National Basketball Association</dt>
          <dd>
            The final ranking is determined by the NBA Playoffs. The NBA Finals
            will determine 1st and 2nd, losing in the conference finals will
            earn you 3rd-4th points, and losing in the conference semifinals
            will earn you 5th-8th points.
          </dd>
          <dt>NCAA Basketball - D1 Men's</dt>
          <dd>
            The final ranking is determined by the season-ending tournament,
            branded as March Madness. The winner of the finals will be 1st, the
            runner-up will be 2nd, the other two final four participants will be
            3rd and 4th, and the losers of elite eight will be 5th-8th.
          </dd>
          <dt>NCAA Basketball - D1 Women's</dt>
          <dd>
            The final ranking is determined by the season-ending tournament,
            branded as Women's March Madness. The winner of the finals will be
            1st, the runner-up will be 2nd, the other two final four
            participants will be 3rd and 4th, and the losers of elite eight will
            be 5th-8th.
          </dd>
          <dt>NCAA Football - FBS</dt>
          <dd>
            The final ranking is determined by the College Football Playoff and
            points are awarded based on finals/semifinals/quarterfinals in the
            bracket.
          </dd>
          <dt>NCAA Lacrosse - D1 Men's</dt>
          <dd>
            The final ranking is determined by the D1 Men's Lacrosse Tournament
            and points are awarded based on finals/semifinals/quarterfinals in
            the bracket.
          </dd>
          <dt>National Football League</dt>
          <dd>
            The final ranking is determined by the NFL Playoffs and points are
            awarded based on finals/semifinals/quarterfinals in the bracket.
          </dd>
          <dt>National Hockey League</dt>
          <dd>
            The final ranking is determined by the NHL Playoffs and points are
            awarded based on finals/semifinals/quarterfinals in the bracket.
          </dd>
          <dt>PDC World Darts Championship</dt>
          <dd>
            The final ranking is determined by the PDC World Darts Championship
            Bracket and points are awarded based on
            finals/semifinals/quarterfinals in the bracket.
          </dd>
          <dt>Tennis - Men's</dt>
          <dd>
            The final ranking is determined by using qualifying points detailed
            under 3.2. The tournaments that will be used to score this season
            will be the following:
            <ul>
              <li>2025 French Open</li>
              <li>2025 Wimbledon</li>
              <li>2025 US Open</li>
              <li>2026 Australian Open</li>
            </ul>
          </dd>
          <dt>Tennis - Women's</dt>
          <dd>
            The final ranking is determined by using qualifying points detailed
            under 3.2. The tournaments that will be used to score this season
            will be the following:
            <ul>
              <li>2025 French Open</li>
              <li>2025 Wimbledon</li>
              <li>2025 US Open</li>
              <li>2026 Australian Open</li>
            </ul>
          </dd>
          <dt>UEFA Champions League</dt>
          <dd>
            The final ranking is determined by the knockout stage and points are
            awarded based on finals/semifinals/quarterfinals in the bracket. Due
            to where the tournament falls and the start of the season, all teams
            that have not been eliminated from the Champions League at the start
            of the draft will remain in the pool for the draft, which does allow
            a 16-team league to have teams that draft more than one team.
          </dd>
        </dl>
        <h3>4. Draft</h3>
        <p>
          4.1. The draft will be a snake draft, with no third round reversal.
        </p>
        <p>
          4.2. The draft will take place over Discord, with a pick timer set at
          12 hours per pick. There will be no overnight pause.
        </p>
        <p>
          4.3. If a player does not pick when their timer is up, the next person
          is allowed to pick, but a team/individual will not be chosen for the
          player that missed their pick. They are able to choose from the
          available pool of players when they do make their pick, but cannot
          pick players that have since been drafted after their clock expired.
        </p>
        <p>4.4. Pick trading is not allowed.</p>
        <h3>5. Season</h3>
        <p>5.1. There is no trading of players throughout the season.</p>
        <p>
          5.2. There are no waivers to pick up other players throughout the
          season.
        </p>
      </div>
    </Section>
  );
};

export default OmniYearRules;
