import type { LoaderFunctionArgs } from '@remix-run/node';
import { useOutletContext } from '@remix-run/react';
import clsx from 'clsx';
import { Fragment, useState } from 'react';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import CareerCard, { MiniStat } from '~/components/layout/profile/CareerCard';
import ContestEmptyState from '~/components/layout/profile/ContestEmptyState';
import LeadContext from '~/components/layout/profile/LeadContext';
import ProfileSection from '~/components/layout/profile/ProfileSection';
import StatusText, {
  CurrentSeason,
} from '~/components/layout/profile/StatusText';
import {
  ordinal,
  pct,
  plural,
  weekLabel,
} from '~/components/layout/profile/format';
import { RESULT_TEXT, TEXT } from '~/components/layout/profile/tones';
import type { StatusTone } from '~/components/layout/profile/tones';
import { RangeBar, SplitBar } from '~/components/ui/bars';
import { ProfileLink } from '~/components/ui/profile-link';
import { YearFilter } from '~/components/ui/segmented-control';
import { ShowAllButton } from '~/components/ui/show-all-button';
import { LeagueMark, Swatch } from '~/components/ui/swatch';
import { MobileCard, MobileCards, Table } from '~/components/ui/table';
import { WinLoss } from '~/components/ui/win-loss';
import { requireProfileMember } from '~/models/profile/access.server';
import type {
  GameLogRow,
  HeadToHeadRow,
  SeasonRow,
  TierRecord,
} from '~/models/profile/league.server';
import { getLeagueProfile } from '~/models/profile/league.server';
import type {
  BracketRecord,
  PostseasonColumns,
} from '~/models/profile/leagueProfile';
import {
  postseasonColumns,
  postseasonTotals,
} from '~/models/profile/leagueProfile';
import type { ProfileSummary } from '~/models/profile/summary.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'League' };

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const userId = await requireProfileMember(request, params.handle);

  return typedjson({ profile: await getLeagueProfile(userId) });
};

const record = (wins: number, losses: number, ties: number) =>
  `${wins}-${losses}-${ties}`;

export default function MemberLeague() {
  const { profile } = useTypedLoaderData<typeof loader>();
  const summary = useOutletContext<ProfileSummary>();

  if (!profile.hasPlayed) {
    return (
      <ContestEmptyState
        contest='the redraft league'
        memberName={summary.user.discordName}
      />
    );
  }

  return (
    <div className='space-y-8'>
      <Highlights profile={profile} />
      <SeasonHistory seasons={profile.seasons} />
      <CareerByTier
        tiers={profile.byTier}
        inProgressYear={profile.inProgressYear}
      />
      <HeadToHead rows={profile.headToHead} />
      <GameLog games={profile.gameLog} />
    </div>
  );
}

function Highlights({
  profile,
}: {
  profile: ReturnType<typeof useTypedLoaderData<typeof loader>>['profile'];
}) {
  const { highlights, playoffs, career } = profile;
  const { bestWeek, worstWeek } = highlights;

  // Only members who have actually been in the sacko bracket get the stat - it
  // is a separate record from the playoffs on purpose.
  const showSacko = playoffs.sackoAppearances > 0 || playoffs.sackos > 0;

  return (
    <ProfileSection title='Career'>
      {/* One card per topic, each led by the number that sums it up, rather
          than a tile per number. Eight equal tiles wrapped onto a second line
          at most widths and gave the eye nowhere to start. */}
      <div className='grid gap-3 md:grid-cols-3'>
        <CareerCard
          title='Regular Season'
          lead={
            <>
              <WinLoss
                wins={career.wins}
                losses={career.losses}
                ties={career.ties}
              />
              <LeadContext>{pct(career.winPct, 1)}</LeadContext>
            </>
          }
          meter={
            <SplitBar
              wins={career.wins}
              losses={career.losses}
              ties={career.ties}
            />
          }
        >
          {/* The lead is the total record, so the split only says anything
              once a median season has been folded into it. */}
          {career.hasAnyMedianSeason && (
            <MiniStat
              label='H2H'
              info='Head to head: their record against the team they played each week.'
              value={
                <WinLoss
                  wins={career.h2hWins}
                  losses={career.h2hLosses}
                  ties={career.h2hTies}
                />
              }
            />
          )}
          <MiniStat
            label='Median'
            info='Their record against the league median score each week, in the seasons that counted it as a second game.'
            value={
              career.hasAnyMedianSeason ? (
                <WinLoss
                  wins={career.medianWins}
                  losses={career.medianLosses}
                  ties={career.medianTies}
                />
              ) : (
                '–'
              )
            }
          />
          <MiniStat
            label='Win Streak'
            value={highlights.longestWinStreak}
            unit='W'
            tone='text-positive'
          />
          <MiniStat
            label='Skid'
            value={highlights.longestLossStreak}
            unit='L'
            tone='text-negative'
          />
        </CareerCard>

        <CareerCard
          title='Scoring'
          lead={
            <>
              {highlights.averagePointsPerGame.toFixed(1)}
              <LeadContext>weekly average</LeadContext>
            </>
          }
          meter={
            bestWeek &&
            worstWeek && (
              <RangeBar
                low={worstWeek.points}
                high={bestWeek.points}
                mark={highlights.averagePointsPerGame}
              />
            )
          }
        >
          <MiniStat
            label='Worst Week'
            value={worstWeek ? worstWeek.points.toFixed(2) : '–'}
            tone='text-negative'
            detail={worstWeek && weekLabel(worstWeek)}
          />
          <MiniStat
            label='Best Week'
            value={bestWeek ? bestWeek.points.toFixed(2) : '–'}
            tone='text-positive'
            detail={bestWeek && weekLabel(bestWeek)}
          />
        </CareerCard>

        <CareerCard
          title='Postseason'
          lead={
            <>
              <WinLoss wins={playoffs.wins} losses={playoffs.losses} />
              {playoffs.championships > 0 && (
                <LeadContext>
                  {plural(playoffs.championships, 'league championship')}
                </LeadContext>
              )}
            </>
          }
          meter={<SplitBar wins={playoffs.wins} losses={playoffs.losses} />}
        >
          <MiniStat label='Playoff Berths' value={playoffs.appearances} />
          {showSacko && (
            <MiniStat
              label='Sacko Bracket'
              value={
                <WinLoss
                  wins={playoffs.sackoWins}
                  losses={playoffs.sackoLosses}
                />
              }
              tone={playoffs.sackos > 0 ? TEXT.sacko : undefined}
              detail={
                playoffs.sackos > 0
                  ? plural(playoffs.sackos, 'sacko')
                  : '0 sackos'
              }
            />
          )}
        </CareerCard>
      </div>
    </ProfileSection>
  );
}

function CareerByTier({
  tiers,
  inProgressYear,
}: {
  tiers: TierRecord[];
  inProgressYear: number | null;
}) {
  // A member in their first season has nothing finished to break down yet.
  if (tiers.length === 0) return null;

  return (
    <ProfileSection
      title='Career by Tier'
      // Says why these lines do not add up to the career record above, which
      // counts the season being played.
      footnote={
        inProgressYear !== null
          ? `Finished seasons only. ${inProgressYear} is added once it ends.`
          : undefined
      }
    >
      <Table
        headers={[
          'Tier',
          'Seasons',
          'Record',
          'Win %',
          'PF',
          'PF/Season',
          'PA',
          'PA/Season',
        ]}
        primaryColumns={[2, 3]}
        numericColumns={[1, 2, 3, 4, 5, 6, 7]}
      >
        {tiers.map(tier => (
          <tr key={tier.tier} className='border-b border-border'>
            <td className='px-2 py-2 font-medium'>{tier.label}</td>
            <td className='px-2 py-2 text-right'>{tier.seasons}</td>
            <td className='px-2 py-2 text-right'>
              {record(tier.wins, tier.losses, tier.ties)}
            </td>
            <td className='px-2 py-2 text-right'>{pct(tier.winPct, 1)}</td>
            <td className='px-2 py-2 text-right'>
              {tier.pointsFor.toFixed(1)}
            </td>
            <td className='px-2 py-2 text-right'>
              <PerSeason value={tier.pointsForPerSeason} />
            </td>
            <td className='px-2 py-2 text-right'>
              {tier.pointsAgainst.toFixed(1)}
            </td>
            <td className='px-2 py-2 text-right'>
              <PerSeason value={tier.pointsAgainstPerSeason} />
            </td>
          </tr>
        ))}
      </Table>
    </ProfileSection>
  );
}

/**
 * A per-season average, which only counts finished seasons - one a few weeks
 * old would drag it down to a fraction of a real one.
 */
function PerSeason({ value }: { value: number | null }) {
  return value === null ? (
    <span className='text-muted-foreground'>–</span>
  ) : (
    <>{value.toFixed(1)}</>
  );
}

function SeasonHistory({ seasons }: { seasons: SeasonRow[] }) {
  const anyMedian = seasons.some(season => season.hasMedianScoring);

  // Year, League and Finish read as words; everything after them is a number.
  const firstNumeric = 3;
  const columns = [
    'Year',
    'League',
    'Finish',
    'Record',
    // Only worth splitting out once a median season makes the two differ.
    ...(anyMedian ? ['H2H', 'Median'] : []),
    'Playoffs',
    'Sacko',
    'PF Rank',
    'PF',
    'PA',
    'Draft',
  ];

  // Looked up by name, since the H2H and Median columns move these along.
  const playoffsColumn = columns.indexOf('Playoffs');
  const sackoColumn = columns.indexOf('Sacko');

  const totals = seasons.reduce(
    (sum, season) => ({
      wins: sum.wins + season.wins,
      losses: sum.losses + season.losses,
      ties: sum.ties + season.ties,
      medianWins: sum.medianWins + season.medianWins,
      medianLosses: sum.medianLosses + season.medianLosses,
      medianTies: sum.medianTies + season.medianTies,
      totalWins: sum.totalWins + season.totalWins,
      totalLosses: sum.totalLosses + season.totalLosses,
      totalTies: sum.totalTies + season.totalTies,
      pointsFor: sum.pointsFor + season.pointsFor,
      pointsAgainst: sum.pointsAgainst + season.pointsAgainst,
    }),
    {
      wins: 0,
      losses: 0,
      ties: 0,
      medianWins: 0,
      medianLosses: 0,
      medianTies: 0,
      totalWins: 0,
      totalLosses: 0,
      totalTies: 0,
      pointsFor: 0,
      pointsAgainst: 0,
    },
  );

  const postseason = postseasonTotals(seasons);

  return (
    <ProfileSection title='By Season'>
      <Table
        headers={columns}
        numericColumns={columns
          .map((_, index) => index)
          .filter(index => index >= firstNumeric)}
        // Finish and the total record; the rest open from each row.
        primaryColumns={[2, 3]}
        headerHints={{
          [playoffsColumn]:
            'Their record in games on the path to the title. Placement games, such as the 3rd place game, are not counted.',
          [sackoColumn]:
            'Their record in games on the path to the sacko. Placement games, such as the 7th place game, are not counted.',
        }}
        footer={
          // A cell per column rather than one spanning three, so a phone
          // hiding the League column hides the right cell in this row too.
          <tr>
            <td className='whitespace-nowrap px-2 py-2'>
              {plural(seasons.length, 'season')}
            </td>
            <td />
            <td />
            <td className='px-2 py-2 text-right'>
              {record(totals.totalWins, totals.totalLosses, totals.totalTies)}
            </td>
            {anyMedian && (
              <>
                <td className='px-2 py-2 text-right'>
                  {record(totals.wins, totals.losses, totals.ties)}
                </td>
                <td className='px-2 py-2 text-right'>
                  {record(
                    totals.medianWins,
                    totals.medianLosses,
                    totals.medianTies,
                  )}
                </td>
              </>
            )}
            {postseasonCells(postseason)}
            {/* A rank is not a thing you can add up. */}
            <td />
            <td className='px-2 py-2 text-right'>
              {totals.pointsFor.toFixed(1)}
            </td>
            <td className='px-2 py-2 text-right'>
              {totals.pointsAgainst.toFixed(1)}
            </td>
            <td />
          </tr>
        }
      >
        {seasons.map(season => (
          <tr key={season.leagueId} className='border-b border-border'>
            <td className='whitespace-nowrap px-2 py-2'>
              {season.year}
              {season.inProgress && <CurrentSeason />}
            </td>
            <td className='px-2 py-2'>
              <LeagueMark name={season.leagueName} year={season.year} />
            </td>
            <td className='px-2 py-2'>
              <Finish season={season} />
            </td>
            <td className='px-2 py-2 text-right'>
              {record(season.totalWins, season.totalLosses, season.totalTies)}
            </td>
            {anyMedian && (
              <>
                <td className='px-2 py-2 text-right text-muted-foreground'>
                  {record(season.wins, season.losses, season.ties)}
                </td>
                <td className='px-2 py-2 text-right text-muted-foreground'>
                  {season.hasMedianScoring
                    ? record(
                        season.medianWins,
                        season.medianLosses,
                        season.medianTies,
                      )
                    : '–'}
                </td>
              </>
            )}
            {postseasonCells(postseasonColumns(season))}
            <td className='px-2 py-2 text-right'>
              {season.pointsForRank ?? '–'}
            </td>
            <td className='px-2 py-2 text-right'>
              {season.pointsFor.toFixed(1)}
            </td>
            <td className='px-2 py-2 text-right'>
              {season.pointsAgainst.toFixed(1)}
            </td>
            <td className='px-2 py-2 text-right'>
              {season.draftPosition ?? '–'}
            </td>
          </tr>
        ))}
      </Table>
    </ProfileSection>
  );
}

/**
 * A row's two postseason cells. Called rather than rendered as a component: the
 * table opens up fragments to count a row's cells, and a component would pass
 * for one cell and fold under the wrong names on a phone.
 */
function postseasonCells(columns: PostseasonColumns) {
  return (
    <>
      <td className='whitespace-nowrap px-2 py-2 text-right'>
        <PostseasonRecord bracketRecord={columns.playoffs} />
      </td>
      <td className='whitespace-nowrap px-2 py-2 text-right'>
        <PostseasonRecord bracketRecord={columns.sacko} />
      </td>
    </>
  );
}

/** A postseason column's record, or a muted dash where the member was not in that bracket. */
function PostseasonRecord({
  bracketRecord,
}: {
  bracketRecord: BracketRecord | null;
}) {
  return bracketRecord ? (
    <>
      {bracketRecord.wins}-{bracketRecord.losses}
    </>
  ) : (
    <span className='text-muted-foreground'>–</span>
  );
}

/**
 * Where a season actually ended, from the postseason brackets rather than the
 * regular-season table - a champion who was the four seed finished first.
 * While a season is being played, where they stand in the table instead.
 */
function Finish({ season }: { season: SeasonRow }) {
  // A season still being played has no finish yet, only a place in the table.
  if (season.standing && !season.finish) {
    return (
      <span className={clsx('whitespace-nowrap', TEXT.live)}>
        {ordinal(season.standing.place)}
        <span className='text-muted-foreground'>
          {' '}
          of {season.standing.fieldSize}
        </span>
      </span>
    );
  }

  if (!season.finish) return <span className='text-muted-foreground'>–</span>;

  // The two ends of the table are the ones worth spotting from across the page.
  const { tone, medal } =
    season.finish === 'Champion'
      ? { tone: 'font-medium', medal: 'medal-gold' as const }
      : season.finish === 'Sacko'
      ? { tone: 'font-medium', medal: 'medal-sacko' as const }
      : season.finish === 'Sacko finalist'
      ? { tone: TEXT.sacko, medal: null }
      : season.place !== null && season.place <= 6
      ? { tone: 'text-foreground', medal: null }
      : { tone: 'text-muted-foreground', medal: null };

  return (
    <span className={clsx('inline-flex items-center gap-1.5', tone)}>
      {medal && <Swatch fill={medal} />}
      {season.finish}
    </span>
  );
}

/**
 * "2020: week 2 W, week 13 L; 2021: week 7 W" - each meeting under its
 * season, with how it went as a letter as well as a colour.
 */
function MeetingsByYear({ meetings }: { meetings: HeadToHeadRow['meetings'] }) {
  const byYear = new Map<number, HeadToHeadRow['meetings']>();
  for (const meeting of meetings) {
    const games = byYear.get(meeting.year);
    if (games) games.push(meeting);
    else byYear.set(meeting.year, [meeting]);
  }

  return (
    <>
      {Array.from(byYear.entries()).map(([year, games], i) => (
        <Fragment key={year}>
          {i > 0 && '; '}
          {year}:{' '}
          {games.map((game, j) => (
            <Fragment key={game.week}>
              {j > 0 && ', '}
              <span className='whitespace-nowrap'>
                week {game.week}{' '}
                <span
                  className={clsx('font-semibold', RESULT_TEXT[game.result])}
                  title={RESULT_WORD[game.result]}
                >
                  {game.result}
                </span>
              </span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </>
  );
}

const RESULT_WORD = { W: 'Win', L: 'Loss', T: 'Tie' } as const;

function HeadToHead({ rows }: { rows: HeadToHeadRow[] }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : rows.slice(0, 15);

  if (rows.length === 0) return null;

  return (
    <ProfileSection title='Head to Head'>
      <Table
        headers={['Opponent', 'Record', 'Meetings', 'When']}
        numericColumns={[1, 2]}
        mobileCards={
          <MobileCards>
            {visible.map(row => (
              <MobileCard
                key={row.opponentUserId}
                title={
                  <ProfileLink userId={row.opponentUserId}>
                    {row.opponentName}
                  </ProfileLink>
                }
                subtitle={plural(row.meetingCount, 'meeting')}
                value={record(row.wins, row.losses, row.ties)}
              >
                <div className='text-sm leading-relaxed text-muted-foreground'>
                  <MeetingsByYear meetings={row.meetings} />
                </div>
              </MobileCard>
            ))}
          </MobileCards>
        }
      >
        {visible.map(row => (
          <tr key={row.opponentUserId} className='border-b border-border'>
            <td className='px-2 py-2'>
              <ProfileLink userId={row.opponentUserId}>
                {row.opponentName}
              </ProfileLink>
            </td>
            <td className='px-2 py-2 text-right'>
              {record(row.wins, row.losses, row.ties)}
            </td>
            <td className='px-2 py-2 text-right'>{row.meetingCount}</td>
            <td className='px-2 py-2 text-sm text-muted-foreground'>
              <MeetingsByYear meetings={row.meetings} />
            </td>
          </tr>
        ))}
      </Table>
      {rows.length > 15 && (
        <ShowAllButton
          total={rows.length}
          noun='opponents'
          showAll={showAll}
          onToggle={() => setShowAll(value => !value)}
        />
      )}
    </ProfileSection>
  );
}

/**
 * Which postseason a game belonged to.
 *
 * Every team plays in one of the two brackets, so a week past the regular
 * season is either a playoff game or a sacko one - "P" said neither. A
 * postseason game with no bracket is a season Sleeper has not finished yet.
 */
function PostseasonStatus({ game }: { game: GameLogRow }) {
  if (game.isRegularSeason) return null;

  const [label, tone]: [string, StatusTone] =
    game.postseasonBracket === 'WINNERS'
      ? ['Playoff', 'highlight']
      : game.postseasonBracket === 'LOSERS'
      ? ['Sacko', 'loss']
      : ['Post', 'neutral'];

  return <StatusText tone={tone}>{label}</StatusText>;
}

function GameLog({ games }: { games: GameLogRow[] }) {
  const years = Array.from(new Set(games.map(game => game.year))).sort(
    (a, b) => b - a,
  );
  const [year, setYear] = useState<number | 'all'>(years[0] ?? 'all');

  const visible = year === 'all' ? games : games.filter(g => g.year === year);

  return (
    <ProfileSection
      title='Game Log'
      action={<YearFilter years={years} value={year} onChange={setYear} />}
    >
      <Table
        headers={['Year', 'Week', '', 'League', 'Opponent', 'Score', 'Result']}
        numericColumns={[1, 5]}
        mobileCards={
          <MobileCards>
            {visible.map(game => (
              <MobileCard
                key={`${game.year}-${game.week}-${
                  game.opponentUserId ?? game.opponentName
                }`}
                title={
                  <>
                    vs{' '}
                    {game.opponentUserId ? (
                      <ProfileLink userId={game.opponentUserId}>
                        {game.opponentName}
                      </ProfileLink>
                    ) : (
                      game.opponentName
                    )}
                  </>
                }
                subtitle={
                  <span className='inline-flex flex-wrap items-center gap-1.5'>
                    {weekLabel(game)}
                    <LeagueMark name={game.leagueName} year={game.year} />
                    <PostseasonStatus game={game} />
                  </span>
                }
                value={
                  <>
                    {game.pointsScored.toFixed(2)} &ndash;{' '}
                    {game.opponentPoints.toFixed(2)}
                  </>
                }
                status={
                  <span
                    className={clsx('font-bold', RESULT_TEXT[game.result])}
                    title={RESULT_WORD[game.result]}
                  >
                    {game.result}
                  </span>
                }
              />
            ))}
          </MobileCards>
        }
      >
        {visible.map(game => (
          <tr
            key={`${game.year}-${game.week}-${
              game.opponentUserId ?? game.opponentName
            }`}
            className='border-b border-border'
          >
            <td className='px-2 py-2'>{game.year}</td>
            <td className='px-2 py-2 text-right'>{game.week}</td>
            <td className='py-2 pr-2'>
              <PostseasonStatus game={game} />
            </td>
            <td className='px-2 py-2'>
              <LeagueMark name={game.leagueName} year={game.year} />
            </td>
            <td className='px-2 py-2'>
              {game.opponentUserId ? (
                <ProfileLink userId={game.opponentUserId}>
                  {game.opponentName}
                </ProfileLink>
              ) : (
                game.opponentName
              )}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {game.pointsScored.toFixed(2)} &ndash;{' '}
              {game.opponentPoints.toFixed(2)}
            </td>
            <td className='px-2 py-2'>
              <span
                className={clsx('font-bold', RESULT_TEXT[game.result])}
                title={RESULT_WORD[game.result]}
              >
                {game.result}
              </span>
            </td>
          </tr>
        ))}
      </Table>
    </ProfileSection>
  );
}
