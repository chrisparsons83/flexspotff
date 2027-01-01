import type { LoaderFunctionArgs } from '@remix-run/node';
import { useTypedLoaderData } from 'remix-typedjson';
import CupPage from '~/components/layout/cup/CupPage';
import { loadCupPage } from '~/libs/cup/bracket.server';
import { requireNumberParam } from '~/utils/number-params';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = {
  title: ({ params }) => `${params.year} Cup`,
};

export const loader = async ({ params }: LoaderFunctionArgs) => {
  return loadCupPage(requireNumberParam(params.year, 'No cup that year'));
};

export default function CupYear() {
  return <CupPage {...useTypedLoaderData<typeof loader>()} />;
}
