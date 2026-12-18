import { Table } from './table';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const table = () =>
  render(
    <Table
      headers={['Season', 'Finish', 'Hit Rank']}
      headerHints={{ 1: 'Among members.', 2: 'Among hits.' }}
    >
      <tr>
        <td>2027</td>
        <td>2nd of 2</td>
        <td>4th of 4</td>
      </tr>
    </Table>,
  );

describe('Table header hints', () => {
  // Opening a Radix popover crashes React under happy-dom, so the hint's
  // content is checked in the browser; this checks the header offers it.
  it('makes a hinted header the trigger for what the column means', () => {
    table();

    const header = screen.getByRole('button', { name: 'Hit Rank' });
    expect(header).toHaveAttribute('aria-haspopup', 'dialog');
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Among hits.')).not.toBeInTheDocument();
  });

  it('leaves a header with no hint as plain text', () => {
    table();

    expect(
      screen.queryByRole('button', { name: 'Season' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Season' }),
    ).toBeInTheDocument();
  });
});
