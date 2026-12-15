import LeaderboardTable from './LeaderboardTable';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

const entries = [
  {
    id: 'a',
    rank: 1,
    name: 'greg_irl',
    league: 'Dragon',
    values: ['156.62'],
    details: <div>dragon starters</div>,
  },
  { id: 'b', rank: 2, name: 'selyk', values: ['139.72'] },
];

describe('LeaderboardTable', () => {
  it('renders a row per entry with its rank and values', () => {
    render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    const first = screen.getByText('greg_irl').closest('tr')!;
    expect(within(first).getByText('1')).toBeInTheDocument();
    expect(within(first).getByText('156.62')).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Points For' }),
    ).toBeInTheDocument();
  });

  // The chevron used to be a click handler on a bare SVG, so the detail rows
  // could not be opened from the keyboard at all.
  it('exposes the expand control as a button and toggles details with it', async () => {
    const user = userEvent.setup();
    render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    expect(screen.queryByText('dragon starters')).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Show details' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(screen.getByText('dragon starters')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Hide details' }),
    ).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(screen.queryByText('dragon starters')).not.toBeInTheDocument();
  });

  it('offers no expand control for an entry with no details', () => {
    render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    // Only the first entry has details.
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  // The D12 boards used to pass these explicitly while the league boards took a
  // blank rank column and a 'Player' heading, which is how the two drifted.
  it('heads the rank and name columns the same way for every board', () => {
    render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    expect(
      screen.getByRole('columnheader', { name: 'Rank' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Manager' }),
    ).toBeInTheDocument();
  });

  it('gives the league a column of its own when an entry has one', () => {
    render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    expect(
      screen.getByRole('columnheader', { name: 'League' }),
    ).toBeInTheDocument();
    const first = screen.getByText('greg_irl').closest('tr')!;
    expect(within(first).getByText('Dragon')).toBeInTheDocument();
  });

  it('cuts a long name with an ellipsis, keeping the expand control whole, when asked to', () => {
    const long = 'Planks #DARNOLDMOGSURPOVERTYTEAM';
    render(
      <LeaderboardTable
        entries={[
          {
            id: 'a',
            rank: 1,
            name: long,
            values: ['12.00'],
            details: <div>picks</div>,
          },
        ]}
        valueHeadings={['Points']}
        truncateNames
      />,
    );

    const cut = screen.getByText(long).closest('.truncate');
    expect(cut).not.toBeNull();
    expect(cut).not.toContainElement(
      screen.getByRole('button', { name: 'Show details' }),
    );
  });

  it('leaves the name uncut by default', () => {
    const { container } = render(
      <LeaderboardTable entries={entries} valueHeadings={['Points For']} />,
    );

    expect(container.querySelector('.truncate')).toBeNull();
    const nameCell = screen.getByText('greg_irl').closest('td')!;
    expect(nameCell.hasAttribute('class')).toBe(false);
    expect(nameCell.firstElementChild!.getAttribute('class')).toBe(
      'flex items-center gap-2',
    );
  });

  it('shows the empty message rather than an empty table', () => {
    render(
      <LeaderboardTable
        entries={[]}
        valueHeadings={['Points For']}
        emptyMessage='No scores recorded yet for week 1.'
      />,
    );

    expect(
      screen.getByText('No scores recorded yet for week 1.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
