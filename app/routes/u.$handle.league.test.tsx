import MemberLeague from './u.$handle.league';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SeasonRow } from '~/models/profile/league.server';

// Read when the page renders, so each test can set its own.
const loaded = { profile: {} as unknown };

vi.mock('~/models/profile/access.server');
vi.mock('~/models/profile/league.server', () => ({
  getLeagueProfile: vi.fn(),
}));
vi.mock('remix-typedjson', () => ({
  typedjson: vi.fn(),
  useTypedLoaderData: () => loaded,
}));
vi.mock('@remix-run/react', async () => {
  const actual = await vi.importActual<object>('@remix-run/react');
  return {
    ...actual,
    useOutletContext: () => ({ user: { discordName: 'panda' } }),
  };
});

const season = (
  year: number,
  playoffBracket: SeasonRow['playoffBracket'],
  playoffWins = 0,
  playoffLosses = 0,
  hasMedianScoring = false,
): SeasonRow => ({
  year,
  leagueId: `league-${year}`,
  leagueName: 'Champions',
  tier: 1,
  inProgress: false,
  standing: null,
  finish: null,
  place: null,
  playoffBracket,
  playoffWins,
  playoffLosses,
  wins: 8,
  losses: 6,
  ties: 0,
  totalWins: 8,
  totalLosses: 6,
  totalTies: 0,
  medianWins: 0,
  medianLosses: 0,
  medianTies: 0,
  hasMedianScoring,
  pointsFor: 1500,
  pointsForRank: 4,
  pointsAgainst: 1400,
  draftPosition: 3,
});

/** The By Season table for these seasons, on a page with nothing else to show. */
function bySeason(seasons: SeasonRow[]) {
  loaded.profile = {
    hasPlayed: true,
    seasons,
    byTier: [],
    headToHead: [],
    gameLog: [],
    inProgressYear: null,
    highlights: {
      bestWeek: null,
      worstWeek: null,
      averagePointsPerGame: 0,
      longestWinStreak: 0,
      longestLossStreak: 0,
    },
    career: {
      wins: 0,
      losses: 0,
      ties: 0,
      winPct: 0,
      hasAnyMedianSeason: false,
    },
    playoffs: {
      wins: 0,
      losses: 0,
      championships: 0,
      appearances: 0,
      sackoWins: 0,
      sackoLosses: 0,
      sackoAppearances: 0,
      sackos: 0,
    },
  };
  render(
    <MemoryRouter>
      <MemberLeague />
    </MemoryRouter>,
  );

  // The first table on the page; the empty Game Log's is the other.
  const table = screen.getAllByRole('table')[0];
  const headers = within(table)
    .getAllByRole('columnheader')
    .map(header => header.textContent);
  const [, ...rows] = within(table).getAllByRole('row');
  const column = (name: string) =>
    rows.map(
      row => row.querySelectorAll('td')[headers.indexOf(name)].textContent,
    );

  return { headers, column };
}

describe('the By Season table', () => {
  it('shows each record under its own bracket, dashes elsewhere and a total for each', () => {
    const { headers, column } = bySeason([
      season(2025, null),
      season(2024, 'LOSERS', 1, 1),
      season(2023, 'WINNERS', 3, 0),
    ]);

    expect(headers.slice(3, 7)).toEqual([
      'Record',
      'Playoffs',
      'Sacko',
      'PF Rank',
    ]);
    // The last row of each is the totals row.
    expect(column('Playoffs')).toEqual(['–', '–', '3-0', '3-0']);
    expect(column('Sacko')).toEqual(['–', '1-1', '–', '1-1']);
  });

  it('totals a bracket the member was never in as a dash', () => {
    const { column } = bySeason([season(2025, 'WINNERS', 0, 1)]);

    expect(column('Sacko')).toEqual(['–', '–']);
  });

  it('folds each column under its own name below desktop width', async () => {
    const user = userEvent.setup();
    bySeason([season(2025, 'LOSERS', 1, 2)]);

    for (const button of screen.getAllByRole('button', { name: 'Show more' })) {
      await user.click(button);
    }
    // happy-dom still counts a removed button as focused, which crashes the
    // next test file to use userEvent, so let go of it while it is on the page.
    (document.activeElement as HTMLElement).blur();

    const folded = (name: string) =>
      screen
        .getAllByRole('rowheader', { name })
        .map(header => header.nextElementSibling?.textContent);
    // The season's panel, then the totals row's.
    expect(folded('Playoffs')).toEqual(['–', '–']);
    expect(folded('Sacko')).toEqual(['1-2', '1-2']);
    expect(folded('PF Rank')).toEqual(['4']);
  });

  it.each([false, true])(
    'explains both postseason headers when median scoring is %s',
    hasMedianScoring => {
      bySeason([season(2025, 'WINNERS', 1, 0, hasMedianScoring)]);

      for (const name of ['Playoffs', 'Sacko']) {
        expect(screen.getByRole('button', { name })).toHaveAttribute(
          'aria-haspopup',
          'dialog',
        );
      }
    },
  );
});
