import { DfsLineup } from '~/components/layout/dfs-survivor/DfsSurvivorStandingsRow';
import LeaderboardTable from '~/components/layout/leaderboard/LeaderboardTable';
import { LockedPicksList } from '~/components/layout/locks-challenge/LocksChallengeStandingsRow';
import { QBPicks } from '~/components/layout/qb-streaming/QBStreamingStandingsRow';
import { LockedBets } from '~/components/layout/spread-pool/SpreadPoolStandingsRow';
import PickChip from '~/components/layout/survivor/PickChip';
import MemberName from '~/components/ui/MemberName';
import { EmptyState } from '~/components/ui/empty-state';
import { ProfileLink } from '~/components/ui/profile-link';
import { Section } from '~/components/ui/section';
import { Table } from '~/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { Truncate } from '~/components/ui/truncate';
import type {
  Breakdown,
  OverallRow,
  StandingsRow,
  SurvivorFigures,
  SurvivorPoolFigures,
  Tone,
  WeeklyFigures,
  WriteupFigures,
} from '~/libs/writeups/figures';
import type { WeekPicks } from '~/libs/writeups/figures.server';
import type { WriteupMember } from '~/libs/writeups/text';
import { cn } from '~/utils';

/** A member's picks for the week, as the game's own standings show them. */
function MemberPicks({ picks, userId }: { picks: WeekPicks; userId: string }) {
  switch (picks.game) {
    case 'QB_STREAMING':
      return (
        <QBPicks pick={picks.picks.find(pick => pick.userId === userId)} />
      );
    case 'SPREAD_POOL':
      return (
        <LockedBets
          picks={picks.picks.filter(pick => pick.userId === userId)}
        />
      );
    case 'LOCKS':
      return (
        <LockedPicksList
          picks={picks.picks.filter(pick => pick.userId === userId)}
        />
      );
    case 'DFS_SURVIVOR':
      return (
        <DfsLineup
          entries={picks.picks.filter(pick => pick.userId === userId)}
          showFlexAsActualPosition={false}
        />
      );
  }
}

const memberLink = (row: StandingsRow) => (
  <ProfileLink userId={row.userId}>
    <MemberName
      nameInTitle
      user={{ discordName: row.name, discordUsername: row.username }}
    />
  </ProfileLink>
);

function Movement({ row, week }: { row: OverallRow; week: number }) {
  if (week === 1) return <>–</>;
  if (row.previousRank === null) return <>New</>;
  const moved = row.previousRank - row.rank;
  if (moved === 0) return <span className='text-muted-foreground'>–</span>;
  return (
    <span
      className={cn(
        'whitespace-nowrap',
        moved > 0 ? 'text-positive' : 'text-negative',
      )}
    >
      {moved > 0 ? `Up ${moved}` : `Down ${-moved}`}
    </span>
  );
}

const tonedText = (text: string, tone: Tone) => (
  <span
    className={cn(
      tone === 'positive' && 'text-positive',
      tone === 'negative' && 'text-negative',
    )}
  >
    {text}
  </span>
);

function BreakdownTable({ breakdown }: { breakdown: Breakdown }) {
  const empty = <EmptyState title='No picks to show yet' />;

  switch (breakdown.kind) {
    case 'quarterbacks':
      return breakdown.lists.every(list => list.rows.length === 0) ? (
        empty
      ) : (
        <>
          {breakdown.lists.map(list => (
            <Section key={list.title} as='h3' title={list.title}>
              <Table
                headers={['QB', 'Points', 'Picks']}
                numericColumns={[1, 2]}
              >
                {list.rows.map(row => (
                  <tr key={row.key}>
                    <td>{row.name}</td>
                    <td className='text-right'>{row.points.toFixed(2)}</td>
                    <td className='text-right'>{row.pickers}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          ))}
        </>
      );
    case 'bets':
      return breakdown.rows.length === 0 ? (
        empty
      ) : (
        <Table
          headers={['Team', 'Bet', 'Bettors', 'Result']}
          numericColumns={[1, 2]}
        >
          {breakdown.rows.map(row => (
            <tr key={row.key}>
              <td>{row.team}</td>
              <td className='text-right'>{row.amount}</td>
              <td className='text-right'>{row.bettors}</td>
              <td>{tonedText(row.result, row.tone)}</td>
            </tr>
          ))}
        </Table>
      );
    case 'teams':
      return breakdown.rows.length === 0 ? (
        empty
      ) : (
        <Table headers={['Team', 'Picks', 'Result']} numericColumns={[1]}>
          {breakdown.rows.map(row => (
            <tr key={row.key}>
              <td>{row.team}</td>
              <td className='text-right'>{row.pickers}</td>
              <td>{tonedText(row.result, row.tone)}</td>
            </tr>
          ))}
        </Table>
      );
    case 'lineups':
      return breakdown.lineups.length === 0 ? (
        empty
      ) : (
        <>
          {breakdown.lineups.map(lineup => (
            <Section
              key={lineup.member.discordId ?? lineup.member.name}
              as='h3'
              title={`${lineup.member.name}, ${lineup.label}`}
            >
              <Table
                headers={['Slot', 'Player', 'Points']}
                numericColumns={[2]}
              >
                {lineup.players.map(player => (
                  <tr key={player.slot}>
                    <td>{player.slot}</td>
                    <td>{player.name}</td>
                    <td className='text-right'>{player.points.toFixed(2)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          ))}
        </>
      );
  }
}

function WeeklyStats({
  figures,
  picks,
}: {
  figures: WeeklyFigures;
  picks: WeekPicks;
}) {
  const { week, results, overall, breakdown } = figures;
  return (
    <Tabs defaultValue='week'>
      <TabsList>
        <TabsTrigger value='week'>Week {week}</TabsTrigger>
        <TabsTrigger value='overall'>Overall</TabsTrigger>
        <TabsTrigger value='breakdown'>Breakdown</TabsTrigger>
      </TabsList>
      <TabsContent value='week'>
        <LeaderboardTable
          entries={results.map(row => ({
            id: row.userId,
            rank: row.rank,
            name: memberLink(row),
            values: [row.label],
            details: <MemberPicks picks={picks} userId={row.userId} />,
          }))}
          nameHeading='Member'
          valueHeadings={[figures.game === 'SPREAD_POOL' ? 'Net' : 'Points']}
          emptyMessage={`No scores yet for week ${week}.`}
          truncateNames
        />
      </TabsContent>
      <TabsContent value='overall'>
        <LeaderboardTable
          entries={overall.map(row => ({
            id: row.userId,
            rank: row.rank,
            name: memberLink(row),
            values: [
              row.label,
              <Movement key='movement' row={row} week={week} />,
            ],
          }))}
          nameHeading='Member'
          valueHeadings={[
            figures.game === 'SPREAD_POOL' ? 'Bank' : 'Points',
            'Moved',
          ]}
          emptyMessage={`No scores through week ${week}.`}
          truncateNames
        />
      </TabsContent>
      <TabsContent value='breakdown'>
        <BreakdownTable breakdown={breakdown} />
      </TabsContent>
    </Tabs>
  );
}

/**
 * One name in a list. A long name is cut with an ellipsis and shows in full on
 * hover; whatever follows it, like a team, is kept whole.
 */
function NameLine({ name, suffix }: { name: string; suffix?: string }) {
  return (
    <li className='flex min-w-0'>
      <Truncate title={name} className='min-w-0'>
        {name}
      </Truncate>
      {suffix && <span className='shrink-0 whitespace-nowrap'>{suffix}</span>}
    </li>
  );
}

function Names({
  title,
  names,
}: {
  title: string;
  names: { name: string; suffix?: string }[];
}) {
  return (
    <Section as='h3' title={title} className='mt-10'>
      {names.length > 0 ? (
        <ul className='grid gap-1 sm:grid-cols-2'>
          {names.map(({ name, suffix }, index) => (
            <NameLine key={index} name={name} suffix={suffix} />
          ))}
        </ul>
      ) : (
        <p className='text-muted-foreground'>Nobody.</p>
      )}
    </Section>
  );
}

const memberName = (member: WriteupMember) => member.name;

function PoolStats({
  pool,
  week,
}: {
  pool: SurvivorPoolFigures;
  week: number;
}) {
  const { summary } = pool;
  return (
    <Section title={pool.name}>
      {summary ? (
        <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-2'>
          <dt className='text-muted-foreground'>Still Alive</dt>
          <dd>
            {summary.aliveAfter} of {summary.aliveBefore}
          </dd>
          {summary.topPick && (
            <>
              <dt className='text-muted-foreground'>Most Picked</dt>
              <dd className='flex items-center gap-2'>
                <PickChip cell={{ kind: 'pick', ...summary.topPick }} />
                {summary.topPick.count} of {summary.aliveBefore}
              </dd>
            </>
          )}
          {pool.winners && (
            <>
              <dt className='text-muted-foreground'>Won By</dt>
              <dd>{pool.winners.map(memberName).join(', ')}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className='text-muted-foreground'>No picks for week {week} yet.</p>
      )}
      <Names
        title='Went Out'
        names={pool.out.map(({ member, team }) => ({
          name: member.name,
          suffix: `, ${team ?? 'no pick'}`,
        }))}
      />
      <Names
        title='Still Alive'
        names={pool.left.map(member => ({ name: member.name }))}
      />
    </Section>
  );
}

const SurvivorStats = ({ figures }: { figures: SurvivorFigures }) => (
  <>
    {figures.pools.map(pool => (
      <PoolStats key={pool.id} pool={pool} week={figures.week} />
    ))}
  </>
);

/** Everything there is to write about a game's week, beside the writeup. */
export default function WriteupStats({
  figures,
  picks,
}: {
  figures: WriteupFigures;
  picks: WeekPicks | null;
}) {
  if (figures.game === 'SURVIVOR') return <SurvivorStats figures={figures} />;
  return picks && <WeeklyStats figures={figures} picks={picks} />;
}
