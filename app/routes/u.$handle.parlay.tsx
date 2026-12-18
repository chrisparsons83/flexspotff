import type { LoaderFunctionArgs } from '@remix-run/node';
import { Link, useOutletContext } from '@remix-run/react';
import clsx from 'clsx';
import { useState } from 'react';
import { typedjson, useTypedLoaderData } from 'remix-typedjson';
import ParlayCard from '~/components/layout/parlay/ParlayCard';
import CareerCard, { MiniStat } from '~/components/layout/profile/CareerCard';
import ContestEmptyState from '~/components/layout/profile/ContestEmptyState';
import FinishMeter from '~/components/layout/profile/FinishMeter';
import LeadContext from '~/components/layout/profile/LeadContext';
import ProfileSection from '~/components/layout/profile/ProfileSection';
import SeasonFinish, {
  Trophies,
} from '~/components/layout/profile/SeasonFinish';
import { CurrentSeason } from '~/components/layout/profile/StatusText';
import { ordinal, pct } from '~/components/layout/profile/format';
import { TEXT } from '~/components/layout/profile/tones';
import { KeyedBar, SplitBar, TallyBars } from '~/components/ui/bars';
import { YearFilter } from '~/components/ui/segmented-control';
import { ShowAllButton } from '~/components/ui/show-all-button';
import { Table } from '~/components/ui/table';
import { formatAmerican } from '~/libs/parlay/odds';
import { weekLabel } from '~/libs/parlay/standings';
import { requireProfileMember } from '~/models/profile/access.server';
import {
  type ParlayLogEntry,
  getParlayProfile,
} from '~/models/profile/parlay.server';
import type {
  ParlayBacked,
  ParlayBetType,
  ParlayCareer,
  ParlaySeason,
} from '~/models/profile/parlayProfile';
import type { ProfileSummary } from '~/models/profile/summary.server';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = { title: 'Parlay Challenge' };

/**
 * Remix runs this alongside the profile's own loader, not after it, so the
 * profile's members-only check does not cover it: it checks for itself.
 */
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const userId = await requireProfileMember(request, params.handle);

  return typedjson({ profile: await getParlayProfile(userId) });
};

const americanOrDash = (american: number | null | undefined) =>
  american === null || american === undefined ? '–' : formatAmerican(american);

/** "2027 Week 6", "2026 Wild Card". */
const hitWeek = (hit: { year: number; weekNumber: number }) =>
  `${hit.year} ${weekLabel(hit.weekNumber)}`;

export default function MemberParlay() {
  const { profile } = useTypedLoaderData<typeof loader>();
  const summary = useOutletContext<ProfileSummary>();

  if (!profile.hasPlayed) {
    return (
      <ContestEmptyState
        contest='the Parlay Challenge'
        memberName={summary.user.discordName}
      />
    );
  }

  return (
    <div className='space-y-8'>
      <Career career={profile.career} seasons={profile.seasons} />
      <BySeason seasons={profile.seasons} />
      <BetTypes rows={profile.betTypes} />
      <MostBacked rows={profile.mostBacked} />
      <ParlayLog
        parlays={profile.log}
        years={profile.seasons.map(season => season.year)}
      />
    </div>
  );
}

function Career({
  career,
  seasons,
}: {
  career: ParlayCareer;
  seasons: ParlaySeason[];
}) {
  const { longestHit } = career;

  return (
    <ProfileSection title='Career'>
      <div className='grid gap-3 sm:grid-cols-2 xl:grid-cols-4'>
        <CareerCard
          title='Longest Hit'
          lead={
            <span className={clsx(longestHit && TEXT.good)}>
              {americanOrDash(longestHit?.americanOdds)}
            </span>
          }
        >
          <MiniStat label='Legs' value={longestHit?.legs ?? '–'} />
          <MiniStat
            label='Week'
            value={longestHit ? hitWeek(longestHit) : '–'}
          />
        </CareerCard>

        <CareerCard
          title='Hit Rate'
          lead={
            <>
              {pct(career.hitRate)}
              {career.fieldHitRate !== null && (
                <LeadContext>
                  {pct(career.fieldHitRate)} for the field
                </LeadContext>
              )}
            </>
          }
          meter={
            <KeyedBar
              entries={[
                { label: 'Hit', count: career.hits, tone: 'positive' },
                { label: 'Void', count: career.voidedParlays, tone: 'neutral' },
                { label: 'Missed', count: career.misses, tone: 'negative' },
              ]}
            />
          }
        >
          <MiniStat label='Hits' value={career.hits} />
          <MiniStat
            label='Average Legs'
            value={career.averageLegs?.toFixed(1) ?? '–'}
          />
          <MiniStat
            label='Average Odds'
            value={americanOrDash(career.averageOdds)}
            hint={`The average odds of the parlays they built${
              career.fieldAverageOdds !== null
                ? `, against ${formatAmerican(
                    career.fieldAverageOdds,
                  )} for the field`
                : ''
            }. Void parlays have no odds.`}
          />
        </CareerCard>

        <CareerCard
          title='Legs Won'
          lead={pct(career.legWinRate)}
          meter={<SplitBar wins={career.legsWon} losses={career.legsLost} />}
        >
          <MiniStat
            label='Near Misses'
            value={career.nearMisses}
            hint='Missed parlays that one lost leg cost'
          />
          <MiniStat
            label='Clean Sweeps'
            value={career.cleanSweeps}
            hint='Weeks all three parlays hit'
          />
          <MiniStat
            label='Average Odds'
            value={americanOrDash(career.averageLegOdds)}
            hint='The average price of the legs they picked'
          />
        </CareerCard>

        <FinishesCard career={career} seasons={seasons} />
      </div>
    </ProfileSection>
  );
}

/** How their seasons have ended, or where they stand in their first. */
function FinishesCard({
  career,
  seasons,
}: {
  career: ParlayCareer;
  seasons: ParlaySeason[];
}) {
  const finished = seasons.flatMap(season =>
    season.finish && !season.inProgress ? [season.finish.rank] : [],
  );

  if (finished.length === 0) {
    return (
      <CareerCard
        title='Standing'
        lead={
          career.current ? (
            <>
              {ordinal(career.current.rank)}
              <LeadContext>of {career.current.fieldSize}</LeadContext>
            </>
          ) : (
            '–'
          )
        }
      >
        <MiniStat label='Parlays' value={career.parlays} />
      </CareerCard>
    );
  }

  return (
    <CareerCard
      title='Finishes'
      lead={
        career.titles > 0 ? (
          <Trophies titles={career.titles} />
        ) : (
          ordinal(career.bestFinish!.rank)
        )
      }
      meter={<FinishMeter ranks={finished} />}
      compactStats
    >
      <MiniStat
        label='Titles'
        value={career.titles}
        tone={career.titles > 0 ? TEXT.champion : undefined}
      />
      <MiniStat label='Top 3' value={career.topThrees} />
      <MiniStat label='Top 5' value={career.topFives} />
    </CareerCard>
  );
}

function BySeason({ seasons }: { seasons: ParlaySeason[] }) {
  return (
    <ProfileSection title='By Season'>
      <Table
        headers={[
          'Season',
          'Finish',
          'Hit Rank',
          'Longest Hit',
          'Hits',
          'Parlays',
          'Hit Rate',
          'Average Odds',
          'Legs Won',
        ]}
        numericColumns={[3, 4, 5, 6, 7, 8]}
        headerHints={{
          1: 'Their place this season among the members who hit a parlay, ranked by each member’s longest hit. It decides the season’s champion.',
          2: 'Where their longest hit this season ranks among all the parlays that hit.',
        }}
        primaryColumns={[1, 2]}
      >
        {seasons.map(season => (
          <tr key={season.year} className='border-b border-border'>
            <td className='px-2 py-2'>
              <Link to={`/games/parlay-challenge/standings/${season.year}`}>
                {season.year}
              </Link>
              {season.inProgress && <CurrentSeason />}
            </td>
            <td className='whitespace-nowrap px-2 py-2'>
              <SeasonFinish
                finish={season.finish}
                champion={season.finish?.rank === 1 && !season.inProgress}
              />
            </td>
            <td className='whitespace-nowrap px-2 py-2'>
              <SeasonFinish finish={season.hitRank} champion={false} />
            </td>
            <td
              className={clsx(
                'whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums',
                season.longestHit && TEXT.good,
              )}
            >
              {americanOrDash(season.longestHit?.americanOdds)}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>{season.hits}</td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {season.parlays}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {pct(season.hitRate)}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {americanOrDash(season.averageOdds)}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {pct(season.legWinRate)}
            </td>
          </tr>
        ))}
      </Table>
    </ProfileSection>
  );
}

function BetTypes({ rows }: { rows: ParlayBetType[] }) {
  if (rows.length === 0) return null;

  return (
    <ProfileSection title='Bet Types'>
      <Table
        headers={['Type', 'Legs', 'Won', 'Lost', 'Win %']}
        numericColumns={[1, 2, 3, 4]}
      >
        {rows.map(row => (
          <tr key={row.category} className='border-b border-border'>
            <td className='px-2 py-2 font-medium text-foreground'>
              {row.label}
            </td>
            <td className='px-2 py-2 text-right tabular-nums'>{row.legs}</td>
            <td className='px-2 py-2 text-right tabular-nums'>{row.won}</td>
            <td className='px-2 py-2 text-right tabular-nums'>{row.lost}</td>
            <td className='px-2 py-2 text-right tabular-nums'>
              {pct(row.winRate)}
            </td>
          </tr>
        ))}
      </Table>
    </ProfileSection>
  );
}

const MOST_BACKED = 10;

function MostBacked({ rows }: { rows: ParlayBacked[] }) {
  if (rows.length === 0) return null;

  return (
    <ProfileSection title='Most Backed'>
      <TallyBars
        unit={['leg', 'legs']}
        tallies={rows.slice(0, MOST_BACKED).map(row => ({
          key: row.key,
          label: row.name,
          count: row.legs,
          detail: `${row.won}–${row.lost}`,
        }))}
      />
    </ProfileSection>
  );
}

const LOG_PREVIEW = 6;

function ParlayLog({
  parlays,
  years,
}: {
  parlays: ParlayLogEntry[];
  years: number[];
}) {
  const [year, setYear] = useState<number | 'all'>(years[0]);
  const [showAll, setShowAll] = useState(false);
  const shown = parlays.filter(
    parlay => year === 'all' || parlay.year === year,
  );
  const visible = showAll ? shown : shown.slice(0, LOG_PREVIEW);

  return (
    <ProfileSection
      title='Parlay Log'
      action={
        <YearFilter
          years={years}
          value={year}
          onChange={value => {
            setYear(value);
            setShowAll(false);
          }}
        />
      }
    >
      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {visible.map(parlay => (
          <ParlayCard
            key={parlay.id}
            title={`${year === 'all' ? `${parlay.year} ` : ''}${weekLabel(
              parlay.weekNumber,
            )}, Parlay ${parlay.slot}`}
            legs={parlay.legs}
          />
        ))}
      </div>
      {shown.length > LOG_PREVIEW && (
        <ShowAllButton
          total={shown.length}
          noun='parlays'
          showAll={showAll}
          onToggle={() => setShowAll(value => !value)}
        />
      )}
    </ProfileSection>
  );
}
