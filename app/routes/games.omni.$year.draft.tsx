import type { LoaderFunctionArgs } from '@remix-run/node';
import { useTypedLoaderData } from 'remix-typedjson';
import OmniDraftBoard from '~/components/layout/omni/OmniDraftBoard';
import { BoardWidthToggle } from '~/components/ui/draft-board';
import { Section } from '~/components/ui/section';
import { getOmniSeason } from '~/models/omniseason.server';
import { requireNumberParam } from '~/utils/number-params';
import { type RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = {
  width: 'expandable',
  title: 'Draft Board',
};

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const year = requireNumberParam(params.year, 'No Omni that year');

  const season = await getOmniSeason(year);
  if (!season) {
    throw new Response('No Omni that year', { status: 404 });
  }

  for (const omniTeam of season.omniTeams) {
    omniTeam.draftPicks.sort((a, b) => a.pickNumber - b.pickNumber);
  }

  season.omniTeams.sort(
    (a, b) => a.draftPicks[0].pickNumber - b.draftPicks[0].pickNumber,
  );

  return { year, season };
};

export default function OmniDraft() {
  const { season } = useTypedLoaderData<typeof loader>();

  return (
    <Section
      title='Draft Board'
      action={<BoardWidthToggle />}
      description='Each pick shaded by the points it scored; red is a pick whose season ended with none.'
    >
      <OmniDraftBoard teams={season.omniTeams} />
    </Section>
  );
}
