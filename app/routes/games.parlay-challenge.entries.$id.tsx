import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { Form, useNavigation } from '@remix-run/react';
import { useEffect, useState } from 'react';
import {
  typedjson,
  useTypedActionData,
  useTypedLoaderData,
} from 'remix-typedjson';
import ParlayCard from '~/components/layout/parlay/ParlayCard';
import ParlayGameLines from '~/components/layout/parlay/ParlayGameLines';
import ParlaySlip from '~/components/layout/parlay/ParlaySlip';
import type { ParlayLegView } from '~/components/layout/parlay/types';
import { gamesView, legName, legView } from '~/components/layout/parlay/views';
import Alert from '~/components/ui/Alert';
import { Button } from '~/components/ui/button';
import { EmptyState } from '~/components/ui/empty-state';
import { Section } from '~/components/ui/section';
import { correlatedDecimalOdds } from '~/libs/parlay/correlation';
import { leftOffBoard } from '~/libs/parlay/markets';
import { formatParlayOdds } from '~/libs/parlay/odds';
import {
  parlaysForWeek,
  isLocked,
  locksAt,
  sameParlay,
  saveProblem,
  toggleLine,
} from '~/libs/parlay/slip';
import { weekLabel } from '~/libs/parlay/standings';
import {
  deleteParlay,
  getParlaysByUserAndWeek,
  saveParlay,
} from '~/models/parlay.server';
import {
  getOfferedParlayLines,
  getParlayLinesByIds,
} from '~/models/parlayline.server';
import { getParlayWeek } from '~/models/parlayweek.server';
import { authenticator } from '~/services/auth.server';
import { cn } from '~/utils';
import type { RouteHandle } from '~/utils/route-handle';
import { getCurrentTime } from '~/utils/time';

export const handle: RouteHandle = { title: 'My Entry' };

const error = (message: string) =>
  typedjson({ status: 'error' as const, message });

export const action = async ({ params, request }: ActionFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });

  const parlayWeekId = params.id;
  if (!parlayWeekId) throw new Error(`No parlay week ID set`);

  const parlayWeek = await getParlayWeek(parlayWeekId);
  // A week an admin has not opened is not there as far as members can tell.
  if (!parlayWeek || !parlayWeek.isOpen) {
    return error('This week is not open for parlays.');
  }
  if (parlayWeek.isWeekScored) {
    return error('This week has been scored.');
  }

  const formData = await request.formData();
  const slot = Number(formData.get('slot'));
  if (
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > parlaysForWeek(parlayWeek.weekNumber)
  ) {
    return error('Form has not been formed correctly');
  }

  const now = getCurrentTime();
  const parlays = await getParlaysByUserAndWeek(user.id, parlayWeek.id);
  const saved = parlays.find(parlay => parlay.slot === slot);
  // The games' kickoffs as they stand now, not the lock time stored at save:
  // a game moved later or earlier moves the lock with it.
  if (saved?.legs.some(leg => leg.line.nflGame.gameStartTime <= now)) {
    return error(`Parlay ${slot} locked at its first kickoff.`);
  }

  if (formData.get('_action') === 'clear') {
    await deleteParlay(user.id, parlayWeek.id, slot);
    return typedjson({
      status: 'success' as const,
      message: `Parlay ${slot} has been cleared.`,
      cleared: slot,
    });
  }

  const lineIds = [
    ...new Set(formData.getAll('lineId').filter((id): id is string => !!id)),
  ];
  const lines = (await getParlayLinesByIds(lineIds)).filter(
    line => line.parlayWeekId === parlayWeek.id && !leftOffBoard(line),
  );
  if (lines.length !== lineIds.length) {
    return error('A leg on this parlay is not on this week’s board.');
  }

  const legs = lines.map(line => ({
    id: line.id,
    name: legName(line),
    group: line.group,
    priceAmerican: line.priceAmerican,
    kickoff: line.nflGame.gameStartTime,
    isWithdrawn: line.isWithdrawn,
    gameId: line.nflGameId,
    market: line.market,
    selection: line.selection,
    point: line.point,
    playerName: line.playerName,
    playerTeam: line.playerTeam,
  }));
  const problem = saveProblem(legs, now);
  if (problem) return error(problem);

  // One winning parlay saved twice would take two places on the leaderboard.
  const same = sameParlay(
    lines,
    parlays.filter(parlay => parlay.slot !== slot),
  );
  if (same) {
    return error(
      `This is the same as Parlay ${same.slot}. Change at least one leg to save.`,
    );
  }

  await saveParlay({
    userId: user.id,
    parlayWeekId: parlayWeek.id,
    slot,
    lineIds,
    decimalOdds: correlatedDecimalOdds(legs),
    locksAt: locksAt(legs) as Date,
  });

  return typedjson({
    status: 'success' as const,
    message: `Parlay ${slot} has been saved.`,
  });
};

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });

  const parlayWeekId = params.id;
  if (!parlayWeekId) throw new Error(`No parlay week ID set`);

  const parlayWeek = await getParlayWeek(parlayWeekId);
  const now = getCurrentTime();

  if (!parlayWeek || !parlayWeek.isOpen) {
    return typedjson({
      notOpenYet: parlayWeek
        ? 'This week is not open for parlays yet.'
        : 'This week is not set up yet.',
      weekNumber: parlayWeek?.weekNumber ?? null,
      isScored: false,
      games: [],
      slots: emptySlots(),
      now,
    });
  }

  const [lines, parlays] = await Promise.all([
    getOfferedParlayLines(parlayWeek.id),
    getParlaysByUserAndWeek(user.id, parlayWeek.id),
  ]);

  const slots = emptySlots(parlayWeek.weekNumber);
  for (const parlay of parlays) {
    slots[parlay.slot - 1] = parlay.legs.flatMap(
      leg => legView(leg.line) ?? [],
    );
  }

  return typedjson({
    notOpenYet: false as const,
    weekNumber: parlayWeek.weekNumber,
    isScored: parlayWeek.isWeekScored,
    games: gamesView(lines),
    slots,
    now,
  });
};

function emptySlots(weekNumber = 0): ParlayLegView[][] {
  return Array.from({ length: parlaysForWeek(weekNumber) }, () => []);
}

export default function ParlayChallengeEntry() {
  const { notOpenYet, weekNumber, isScored, games, slots, now } =
    useTypedLoaderData<typeof loader>();
  const actionData = useTypedActionData<typeof action>();
  const navigation = useNavigation();
  const [drafts, setDrafts] = useState(slots);
  // A cleared parlay's draft goes with it; the other slots keep theirs.
  useEffect(() => {
    const cleared =
      actionData && 'cleared' in actionData ? actionData.cleared : null;
    if (typeof cleared !== 'number') return;
    const index = cleared - 1;
    setDrafts(current => current.map((draft, i) => (i === index ? [] : draft)));
  }, [actionData]);
  const [active, setActive] = useState(0);
  // Games already under way start folded: nothing on them can be picked.
  const [folded, setFolded] = useState(
    () =>
      new Set(games.filter(game => game.kickoff <= now).map(game => game.id)),
  );
  const setGameOpen = (gameId: string, open: boolean) =>
    setFolded(current => {
      const next = new Set(current);
      if (open) next.delete(gameId);
      else next.add(gameId);
      return next;
    });

  const name = weekNumber ? weekLabel(weekNumber) : 'This Week';

  if (notOpenYet) {
    return (
      <Section title={`${name} Entry`}>
        <EmptyState title={notOpenYet} />
      </Section>
    );
  }

  // A locked parlay is what was saved: a draft left over from before the lock
  // was never saved, so the slip, the bar and the board show the saved legs.
  const shown = drafts.map((draft, index) =>
    isLocked(slots[index], now) ? slots[index] : draft,
  );
  const legs = shown[active];
  const savedLocked = isLocked(slots[active], now);
  const update = (next: ParlayLegView[]) =>
    setDrafts(current =>
      current.map((slot, index) => (index === active ? next : slot)),
    );
  const gameLabel = (gameId: string) => {
    const game = games.find(game => game.id === gameId);
    return game ? `${game.awayTeam} at ${game.homeTeam}` : '';
  };

  if (isScored) {
    return (
      <Section title={`${name} Parlays`}>
        {slots.every(slot => slot.length === 0) ? (
          <EmptyState title='No parlays this week' />
        ) : (
          <div className='grid gap-4 md:grid-cols-3'>
            {slots.map(
              (slot, index) =>
                slot.length > 0 && (
                  <ParlayCard
                    key={index}
                    title={`Parlay ${index + 1}`}
                    legs={slot}
                  />
                ),
            )}
          </div>
        )}
      </Section>
    );
  }

  return (
    <Section
      title={`${name} Entry`}
      description='Each parlay locks when its first game kicks off.'
    >
      <div
        className={cn(
          'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]',
          legs.length > 0 && 'pb-20 lg:pb-0',
        )}
      >
        <div className='grid max-w-3xl grid-cols-1 gap-4'>
          {games.length === 0 && <EmptyState title='No lines on offer' />}
          {games.length > 1 && (
            <div className='flex justify-end gap-2'>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                disabled={folded.size === 0}
                onClick={() => setFolded(new Set())}
              >
                Expand All
              </Button>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                disabled={folded.size === games.length}
                onClick={() => setFolded(new Set(games.map(game => game.id)))}
              >
                Collapse All
              </Button>
            </div>
          )}
          {games.map(game => (
            <ParlayGameLines
              key={game.id}
              game={game}
              open={!folded.has(game.id)}
              onOpenChange={open => setGameOpen(game.id, open)}
              selectedIds={new Set(legs.map(leg => leg.id))}
              onToggle={line =>
                !savedLocked &&
                update(
                  toggleLine(legs, {
                    ...line,
                    gameLabel: gameLabel(line.gameId),
                  }),
                )
              }
              now={now}
            />
          ))}
        </div>
        <Form method='POST' id='parlay-slip' className='lg:sticky lg:top-6'>
          {/* Beside the Save button, where the member is looking. */}
          {actionData?.message && (
            <Alert
              message={actionData.message}
              status={actionData.status}
              className='mb-4'
            />
          )}
          <input type='hidden' name='slot' value={active + 1} />
          {legs.map(leg => (
            <input key={leg.id} type='hidden' name='lineId' value={leg.id} />
          ))}
          <fieldset disabled={navigation.state !== 'idle'}>
            <ParlaySlip
              slots={shown}
              activeSlot={active}
              onSlotChange={setActive}
              onRemove={id => update(legs.filter(leg => leg.id !== id))}
              locked={savedLocked}
              saved={slots[active].length > 0}
              now={now}
            />
          </fieldset>
        </Form>
      </div>
      {/* On a phone the slip sits under every game, so a bar along the foot
          of the screen keeps the parlay in sight and links down to it. */}
      {legs.length > 0 && (
        <a
          href='#parlay-slip'
          className='fixed inset-x-0 bottom-0 z-10 flex items-center justify-between gap-4 border-t border-border bg-card px-4 py-3 no-underline lg:hidden'
        >
          <span>
            <span className='font-semibold'>Parlay {active + 1}</span>{' '}
            <span className='text-muted-foreground'>
              {legs.length} {legs.length === 1 ? 'leg' : 'legs'}
            </span>
          </span>
          <span className='flex items-center gap-3'>
            <span className='text-lg font-extrabold tabular-nums'>
              {formatParlayOdds(legs) ?? 'None'}
            </span>
            <span className='font-semibold text-primary'>View Slip</span>
          </span>
        </a>
      )}
    </Section>
  );
}
