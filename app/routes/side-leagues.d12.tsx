import type { LoaderFunctionArgs } from '@remix-run/node';
import { Outlet } from '@remix-run/react';
import type { ReactNode } from 'react';
import { typedjson, useTypedRouteLoaderData } from 'remix-typedjson';
import { d12Tabs } from '~/components/layout/side-leagues/tabs';
import GoBox from '~/components/ui/GoBox';
import { PageHeader } from '~/components/ui/page-header';
import { RouteError } from '~/components/ui/route-error';
import { SubNav } from '~/components/ui/sub-nav';
import { getAllD12SeasonYears } from '~/models/d12season.server';
import { getNewestD12WeekByYear } from '~/models/d12weekscore.server';
import { readNumberParam } from '~/utils/number-params';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'D12' };

const ROUTE_ID = 'routes/side-leagues.d12';

const D12_DESCRIPTION =
  'Twelve best-ball leagues with the same twelve managers, and each manager drafts once from every slot. The most points across all twelve through week 17 wins.';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const years = await getAllD12SeasonYears();
  // The season in the URL, or the newest one on the history page.
  const year = params.year ? readNumberParam(params.year) : years[0];
  const week = year ? await getNewestD12WeekByYear(year) : null;

  return typedjson({
    years,
    season: year ? { year, week } : null,
  });
};

/** The section's header and tabs, around a page or the error it hit. */
function D12Layout({ children }: { children: ReactNode }) {
  // By route id, as an error boundary can't read its own loader's data. It is
  // missing when this layout's loader is what failed.
  const data = useTypedRouteLoaderData<typeof loader>(ROUTE_ID);
  const { years = [], season = null } = data ?? {};

  return (
    <>
      <PageHeader
        title={season ? `D12 ${season.year}` : 'D12'}
        description={D12_DESCRIPTION}
        nav={
          <SubNav
            label='D12'
            items={d12Tabs(season)}
            picker={
              years.length > 1 && (
                <GoBox
                  buttonText='Season'
                  options={years.map(year => ({
                    label: `${year}`,
                    url: `/side-leagues/d12/${year}`,
                  }))}
                />
              )
            }
          />
        }
      />
      {children}
    </>
  );
}

export default function D12() {
  return (
    <D12Layout>
      <Outlet />
    </D12Layout>
  );
}

export function ErrorBoundary() {
  return (
    <D12Layout>
      <RouteError />
    </D12Layout>
  );
}
