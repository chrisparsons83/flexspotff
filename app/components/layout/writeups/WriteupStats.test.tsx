import WriteupStats from './WriteupStats';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SurvivorFigures } from '~/libs/writeups/figures';

const LONG = 'Planks #DARNOLDMOGSURPOVERTYTEAM';

const figures: SurvivorFigures = {
  game: 'SURVIVOR',
  year: 2026,
  week: 14,
  notReady: null,
  pools: [
    {
      id: 'pool',
      name: 'Survivor Pool',
      summary: null,
      out: [{ member: { discordId: '1', name: LONG }, team: 'Chiefs' }],
      left: [{ discordId: '2', name: 'Gone Fishing #LONGHASHTAGNAMEHERE' }],
      winners: null,
    },
  ],
};

describe('WriteupStats Survivor lists', () => {
  it('cuts a long name in Went Out but keeps the team whole beside it', () => {
    render(<WriteupStats figures={figures} picks={null} />);

    expect(screen.getByText(LONG).closest('.truncate')).not.toBeNull();

    const team = screen.getByText(', Chiefs');
    expect(team.closest('.truncate')).toBeNull();
  });

  it('shows a cut name in Went Out in full on hover', () => {
    render(<WriteupStats figures={figures} picks={null} />);

    expect(screen.getByText(LONG)).toHaveAttribute('title', LONG);
  });

  it('shows a cut name in Still Alive in full on hover', () => {
    render(<WriteupStats figures={figures} picks={null} />);

    const alive = 'Gone Fishing #LONGHASHTAGNAMEHERE';
    expect(screen.getByText(alive)).toHaveAttribute('title', alive);
  });
});
