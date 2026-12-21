import type { LoaderFunctionArgs } from '@remix-run/node';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import { Bracket } from '~/components/playoffs/Bracket';
import { Section } from '~/components/ui/section';
import { bracketIsSet, requireLeague } from '~/libs/leagues/page.server';
import { getPlayoffGamesByLeague } from '~/models/playoffgame.server';
import { getTeams } from '~/models/team.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Playoffs' };

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const league = await requireLeague({ params, request });
  if (!(await bracketIsSet(league))) {
    throw new Response('No playoffs yet', { status: 404 });
  }
  const [games, teams] = await Promise.all([
    getPlayoffGamesByLeague(league.id),
    getTeams(league.id),
  ]);
  return typedjson({ games, teamCount: teams.length });
};

const BRACKETS = [
  { key: 'WINNERS', title: 'Winners Bracket' },
  { key: 'LOSERS', title: 'Sacko Bracket' },
] as const;

export default function LeaguePlayoffs() {
  const { games, teamCount } = useTypedLoaderData<typeof loader>();

  return (
    <>
      {BRACKETS.map(bracket => {
        const inBracket = games.filter(game => game.bracket === bracket.key);
        if (inBracket.length === 0) return null;
        return (
          <Section key={bracket.key} title={bracket.title}>
            <Bracket games={inBracket} teamCount={teamCount} />
          </Section>
        );
      })}
    </>
  );
}
