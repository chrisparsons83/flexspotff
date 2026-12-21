import MemberName from '~/components/ui/MemberName';
import { ProfileLink } from '~/components/ui/profile-link';
import type { BracketKind } from '~/libs/bracket';
import { gameLabel, roundTitle } from '~/libs/bracket';
import { layoutBracket } from '~/libs/bracket-layout';
import { cn } from '~/utils';

type BracketTeam = {
  id: string;
  user: {
    id: string;
    discordName: string;
    discordUsername?: string | null;
  } | null;
} | null;

/** One stored playoff game with the teams on each side. */
export type BracketGame = {
  id: string;
  bracket: BracketKind;
  round: number;
  matchupId: number;
  placement: number | null;
  countsTowardRecord: boolean;
  topFromMatchupId: number | null;
  bottomFromMatchupId: number | null;
  winningTeamId: string | null;
  advancingTeamId: string | null;
  topTeam: BracketTeam;
  bottomTeam: BracketTeam;
};

/*
 * The bracket is drawn at fixed sizes so every game's place, and so every
 * line, is known without measuring the page. It keeps this width at every
 * screen size and scrolls sideways rather than stacking.
 */
const TITLE_HEIGHT = 32;
const LABEL_HEIGHT = 24;
const TEAM_HEIGHT = 38;
const CARD_WIDTH = 224;
const CARD_HEIGHT = TEAM_HEIGHT * 2;
const ROW_PITCH = LABEL_HEIGHT + CARD_HEIGHT + 16;
const COLUMN_GAP = 48;

/**
 * Who to bold: the team moving on in a game along the path to the title or the
 * sacko - in the sacko bracket that is the lower scorer, so the bold name
 * always matches the line - and the higher scorer in a placement game.
 */
const emphasisedTeamId = (game: BracketGame) =>
  game.countsTowardRecord ? game.advancingTeamId : game.winningTeamId;

export function Bracket({
  games,
  teamCount,
}: {
  games: BracketGame[];
  teamCount: number;
}) {
  const { columns, positions, connectors, rowCount } = layoutBracket(games);
  const lastRound = columns[columns.length - 1];

  const columnLeft = (column: number) => column * (CARD_WIDTH + COLUMN_GAP);
  const cardTop = (row: number) =>
    TITLE_HEIGHT + row * ROW_PITCH + LABEL_HEIGHT;
  const midline = (matchupId: number) =>
    cardTop(positions.get(matchupId)!.row) + CARD_HEIGHT / 2;

  const width = columns.length * (CARD_WIDTH + COLUMN_GAP) - COLUMN_GAP;
  const height = TITLE_HEIGHT + rowCount * ROW_PITCH - 16;

  return (
    <div className='overflow-x-auto'>
      <div className='relative' style={{ width, height }}>
        <svg
          aria-hidden
          className='absolute inset-0 text-muted-foreground'
          width={width}
          height={height}
        >
          {connectors.map(({ from, to }) => {
            const start = positions.get(from)!;
            const end = positions.get(to)!;
            const x1 = columnLeft(start.column) + CARD_WIDTH;
            const x2 = columnLeft(end.column);
            const bend = x2 - COLUMN_GAP / 2;
            return (
              <path
                key={`${from}-${to}`}
                d={`M${x1} ${midline(from)}H${bend}V${midline(to)}H${x2}`}
                fill='none'
                stroke='currentColor'
                strokeWidth={2}
              />
            );
          })}
        </svg>

        {columns.map((round, column) => (
          <h3
            key={round}
            className='absolute font-bold'
            style={{ left: columnLeft(column), top: 0, width: CARD_WIDTH }}
          >
            {roundTitle(round, lastRound)}
          </h3>
        ))}

        <ul>
          {games.map(game => {
            const { column, row } = positions.get(game.matchupId)!;
            const label = gameLabel({
              bracket: game.bracket,
              placement: game.placement,
              teamCount,
            });
            const emphasised = emphasisedTeamId(game);
            return (
              <li
                key={game.id}
                className='absolute'
                style={{
                  left: columnLeft(column),
                  top: cardTop(row) - LABEL_HEIGHT,
                  width: CARD_WIDTH,
                }}
              >
                <p
                  className='truncate text-sm text-muted-foreground'
                  style={{ height: LABEL_HEIGHT }}
                >
                  {label}
                </p>
                <div className='bg-card'>
                  {[game.topTeam, game.bottomTeam].map((team, i) => (
                    <div
                      key={team?.id ?? i}
                      className={cn(
                        'flex items-center truncate px-4',
                        emphasised &&
                          (team?.id === emphasised
                            ? 'font-bold'
                            : 'text-muted-foreground'),
                      )}
                      style={{ height: TEAM_HEIGHT }}
                    >
                      {team?.user ? (
                        <ProfileLink userId={team.user.id}>
                          <MemberName user={team.user} />
                        </ProfileLink>
                      ) : (
                        'To be decided'
                      )}
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
