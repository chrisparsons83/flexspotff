import Leagues, {
  ErrorBoundary as LeaguesError,
  loader as leaguesLoader,
} from './leagues';
import { loader as adpLoader } from './leagues.adp.($year)';
import D12, {
  ErrorBoundary as D12Error,
  loader as d12Loader,
} from './side-leagues.d12';
import { loader as d12YearLoader } from './side-leagues.d12.$year._index';
import { createRemixStub } from '@remix-run/testing';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('~/models/season.server', () => ({
  getCurrentSeason: vi.fn().mockResolvedValue({ year: 2026 }),
  requireCurrentSeason: vi.fn().mockResolvedValue({ year: 2026 }),
}));
vi.mock('~/models/cup.server', () => ({
  getCups: vi.fn().mockResolvedValue([{ year: 2025 }]),
}));
vi.mock('~/models/d12season.server', () => ({
  getAllD12SeasonYears: vi.fn().mockResolvedValue([2026, 2025]),
  getD12SeasonByYear: vi.fn(),
}));

/** The page itself never shows: its loader refuses the address. */
const Blank = (): null => null;

it.each([
  {
    section: 'Leagues',
    tab: 'Standings',
    url: '/leagues/adp/abc',
    layout: {
      id: 'routes/leagues',
      path: '/leagues',
      Component: Leagues,
      ErrorBoundary: LeaguesError,
      loader: leaguesLoader,
      children: [{ path: 'adp/:year', Component: Blank, loader: adpLoader }],
    },
  },
  {
    section: 'D12',
    tab: 'History',
    url: '/side-leagues/d12/abc',
    layout: {
      id: 'routes/side-leagues.d12',
      path: '/side-leagues/d12',
      Component: D12,
      ErrorBoundary: D12Error,
      loader: d12Loader,
      children: [{ path: ':year', Component: Blank, loader: d12YearLoader }],
    },
  },
])(
  '$section keeps its header and tabs around a 404 for a bad year',
  async ({ section, tab, url, layout }) => {
    const Page = createRemixStub([layout]);
    render(<Page initialEntries={[url]} />);

    expect(await screen.findByText('Page Not Found')).toBeInTheDocument();
    expect(screen.getByText('Season not found.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: section })).toBeInTheDocument();
    expect(screen.getByText(tab)).toBeInTheDocument();
  },
);
