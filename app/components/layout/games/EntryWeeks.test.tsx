import EntryWeeks from './EntryWeeks';
import ThisWeek from './ThisWeek';
import { createRemixStub } from '@remix-run/testing';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { weekLabel } from '~/libs/parlay/standings';

// happy-dom does not name links, so links are found by their text.
const inRouter = (element: React.ReactElement) => {
  const Stub = createRemixStub([{ path: '/', Component: () => element }]);
  return render(<Stub />);
};

describe('playoff weeks by name', () => {
  it('lists entry weeks by round where a game names them', async () => {
    inRouter(
      <EntryWeeks
        weeks={[
          { id: 'sb', week: 22, label: weekLabel(22), status: 'Open' },
          { id: 'w6', week: 6, status: 'Scored' },
        ]}
      />,
    );

    expect(
      (await screen.findByText('Super Bowl')).closest('a'),
    ).toHaveAttribute('href', '/sb');
    expect(screen.getByText('Week 6').closest('a')).toBeInTheDocument();
  });

  it('heads this week, and its standings link, with the round', async () => {
    inRouter(
      <ThisWeek
        week={19}
        status='Open for up to 3 parlays.'
        standingsHref='standings/2026/19'
        entryHref='entries/wc'
        weekLabel={weekLabel}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Wild Card' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Wild Card Standings').closest('a'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Make Your Wild Card Picks').closest('a'),
    ).toBeInTheDocument();
  });

  it('keeps "Week N" for the other games', async () => {
    inRouter(<ThisWeek week={6} status='Open for picks' />);

    expect(
      await screen.findByRole('heading', { name: 'Week 6' }),
    ).toBeInTheDocument();
  });
});
