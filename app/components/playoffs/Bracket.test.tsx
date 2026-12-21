import { Bracket, type BracketGame } from './Bracket';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('~/components/ui/profile-link', () => ({
  ProfileLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const team = (name: string) => ({
  id: `team-${name}`,
  user: { id: `user-${name}`, discordName: name },
});

const A = team('Ada');
const B = team('Bo');
const C = team('Cy');
const D = team('Di');
const E = team('Ed');
const F = team('Flo');

type Overrides = Partial<BracketGame>;

const game = (
  matchupId: number,
  round: number,
  overrides: Overrides = {},
): BracketGame => ({
  id: `game-${matchupId}`,
  bracket: 'WINNERS',
  round,
  matchupId,
  placement: null,
  countsTowardRecord: true,
  topFromMatchupId: null,
  bottomFromMatchupId: null,
  winningTeamId: null,
  advancingTeamId: null,
  topTeam: null,
  bottomTeam: null,
  ...overrides,
});

/**
 * Six teams with two byes, after round 1: Cy and Ed went through, and the later
 * rounds are still to be played.
 */
const winners = (): BracketGame[] => [
  game(1, 1, {
    topTeam: C,
    bottomTeam: F,
    winningTeamId: C.id,
    advancingTeamId: C.id,
  }),
  game(2, 1, {
    topTeam: D,
    bottomTeam: E,
    winningTeamId: E.id,
    advancingTeamId: E.id,
  }),
  game(3, 2, { topTeam: B, bottomTeam: C, bottomFromMatchupId: 1 }),
  game(4, 2, { topTeam: A, bottomTeam: E, bottomFromMatchupId: 2 }),
  game(5, 3, {
    placement: 1,
    topFromMatchupId: 3,
    bottomFromMatchupId: 4,
  }),
  game(6, 3, { placement: 3, countsTowardRecord: false }),
];

const lines = (container: HTMLElement) => container.querySelectorAll('path');

describe('Bracket', () => {
  it('names its columns by distance from the last round', () => {
    render(<Bracket games={winners()} teamCount={12} />);

    expect(
      screen.getAllByRole('heading').map(heading => heading.textContent),
    ).toEqual(['Quarterfinals', 'Semifinals', 'Finals']);
  });

  it('starts a four-round bracket at Round 1', () => {
    render(
      <Bracket
        games={[...winners(), game(7, 4, { topFromMatchupId: 5 })]}
        teamCount={12}
      />,
    );

    expect(
      screen.getAllByRole('heading').map(heading => heading.textContent),
    ).toEqual(['Round 1', 'Quarterfinals', 'Semifinals', 'Finals']);
  });

  it('labels the final and the placement game', () => {
    render(<Bracket games={winners()} teamCount={12} />);

    expect(screen.getByText('Final')).toBeInTheDocument();
    expect(screen.getByText('3rd place game')).toBeInTheDocument();
  });

  it('draws a line from each game to the game its winner plays next', () => {
    const { container } = render(<Bracket games={winners()} teamCount={12} />);

    // 1 → 3, 2 → 4, 3 → 5 and 4 → 5; the placement game has none.
    expect(lines(container)).toHaveLength(4);
  });

  it('draws the lines before any game is decided', () => {
    const undecided = winners().map(g => ({
      ...g,
      winningTeamId: null,
      advancingTeamId: null,
    }));
    const { container } = render(<Bracket games={undecided} teamCount={12} />);

    expect(lines(container)).toHaveLength(4);
  });

  describe('who is bold', () => {
    /** Whether a name is bold, in the nth game as listed. */
    const isBold = (gameIndex: number, name: string) => {
      const item = screen.getAllByRole('listitem')[gameIndex];
      return within(item)
        .getByText(name)
        .closest('div')!
        .className.includes('font-bold');
    };

    it('is the team that moves on, along the path to the title', () => {
      render(<Bracket games={winners()} teamCount={12} />);

      expect(isBold(0, 'Cy')).toBe(true);
      expect(isBold(0, 'Flo')).toBe(false);
    });

    it('is the lower scorer along the path to the sacko, matching the line', () => {
      // Cy moved on by scoring least; Flo outscored them.
      const sacko = [
        game(1, 1, {
          bracket: 'LOSERS',
          topTeam: C,
          bottomTeam: F,
          winningTeamId: F.id,
          advancingTeamId: C.id,
        }),
      ];
      render(<Bracket games={sacko} teamCount={12} />);

      expect(isBold(0, 'Cy')).toBe(true);
      expect(isBold(0, 'Flo')).toBe(false);
    });

    it('is the higher scorer in a placement game, in either bracket', () => {
      const placement = [
        game(1, 1, {
          bracket: 'LOSERS',
          placement: 3,
          countsTowardRecord: false,
          topTeam: C,
          bottomTeam: F,
          winningTeamId: F.id,
          advancingTeamId: C.id,
        }),
      ];
      render(<Bracket games={placement} teamCount={12} />);

      expect(isBold(0, 'Flo')).toBe(true);
      expect(isBold(0, 'Cy')).toBe(false);
    });

    it('is nobody until the game is decided', () => {
      render(<Bracket games={winners()} teamCount={12} />);

      expect(isBold(2, 'Bo')).toBe(false);
      expect(isBold(2, 'Cy')).toBe(false);
    });
  });

  it('labels the sacko bracket by the places it decides', () => {
    const sacko = [
      game(1, 1, {
        bracket: 'LOSERS',
        placement: 5,
        countsTowardRecord: false,
      }),
      game(2, 1, {
        bracket: 'LOSERS',
        placement: 3,
        countsTowardRecord: false,
      }),
      game(3, 2, { bracket: 'LOSERS', placement: 1 }),
    ];
    render(<Bracket games={sacko} teamCount={12} />);

    expect(screen.getByText('7th place game')).toBeInTheDocument();
    expect(screen.getByText('9th place game')).toBeInTheDocument();
    expect(screen.getByText('Sacko final')).toBeInTheDocument();
  });

  it('keeps its width instead of stacking, so a narrow screen scrolls', () => {
    const { container } = render(<Bracket games={winners()} teamCount={12} />);

    expect(container.firstElementChild).toHaveClass('overflow-x-auto');
    expect(container.firstElementChild!.firstElementChild).toHaveStyle({
      width: '768px',
    });
  });
});
