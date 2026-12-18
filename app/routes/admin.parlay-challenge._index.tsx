import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { Form, Link, useNavigation } from '@remix-run/react';
import {
  typedjson,
  useTypedActionData,
  useTypedLoaderData,
} from 'remix-typedjson';
import Alert from '~/components/ui/Alert';
import { Button } from '~/components/ui/button';
import { Field } from '~/components/ui/field';
import { NativeSelect } from '~/components/ui/input';
import { Section } from '~/components/ui/section';
import { Table } from '~/components/ui/table';
import { parlayHasWeek, parlayWeekRuns } from '~/libs/parlay/launch';
import { PHASE_LABEL, phaseOf, weekLabel } from '~/libs/parlay/standings';
import {
  creditsMessage,
  fetchParlayLinesResult,
  parlayLinesFailureMessage,
} from '~/libs/side-games/parlay-lines.server';
import { scoreParlayWeek } from '~/libs/side-games/parlay.server';
import { syncNflGameWeek } from '~/libs/syncs.server';
import {
  getKickedOffNflWeeks,
  getUpcomingNflGameCounts,
  getWeekNflGames,
} from '~/models/nflgame.server';
import { getParlayLineCoverage } from '~/models/parlayline.server';
import {
  createParlayWeek,
  getNewestParlayWeekForYear,
  getParlayWeekByYearAndWeek,
  getParlayWeeksByYear,
  updateParlayWeek,
  writeParlayWeekLines,
} from '~/models/parlayweek.server';
import { getCurrentSeason } from '~/models/season.server';
import { authenticator, requireAdmin } from '~/services/auth.server';
import { SUPER_BOWL_WEEK } from '~/utils/nfl-weeks';

export const action = async ({ request }: ActionFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const formData = await request.formData();
  const action = formData.get('_action');

  if (action === 'createNewWeek') {
    let currentSeason = await getCurrentSeason();
    if (!currentSeason) {
      throw new Error('No active season currently');
    }

    // Any week of a board the season has can be made.
    const newWeek = Number(formData.get('newWeekNumber'));
    if (
      !Number.isInteger(newWeek) ||
      newWeek < 1 ||
      newWeek > SUPER_BOWL_WEEK
    ) {
      return typedjson({ message: 'Pick a week from 1 to the Super Bowl.' });
    }
    if (!parlayHasWeek(newWeek)) {
      return typedjson({ message: `The game has no ${weekLabel(newWeek)}.` });
    }
    if (!parlayWeekRuns(currentSeason.year, newWeek)) {
      return typedjson({
        message: `The ${
          currentSeason.year
        } Parlay Challenge has no ${PHASE_LABEL[
          phaseOf(newWeek)
        ].toLowerCase()}, so ${weekLabel(newWeek)} cannot be created.`,
      });
    }
    if (await getParlayWeekByYearAndWeek(currentSeason.year, newWeek)) {
      return typedjson({ message: `${weekLabel(newWeek)} already exists.` });
    }
    const kickedOff = await getKickedOffNflWeeks(
      currentSeason.year,
      new Date(),
    );
    if (kickedOff.has(newWeek)) {
      return typedjson({
        message: `Every ${weekLabel(
          newWeek,
        )} game has kicked off, so there is nothing left to bet on.`,
      });
    }

    await createParlayWeek({
      year: currentSeason.year,
      weekNumber: newWeek,
      isOpen: false,
      isWeekScored: false,
      autoManaged: false,
      openAlertedAt: null,
      scoreAlertedAt: null,
      openAttempts: 0,
      bracketAlertedAt: null,
    });

    return typedjson({ message: `${weekLabel(newWeek)} has been created` });
  }

  const weekNumberString = formData.get('weekNumber');
  const yearString = formData.get('year');
  if (typeof weekNumberString !== 'string' || typeof yearString !== 'string') {
    return typedjson({ message: 'Nothing has happened.' });
  }

  const year = Number(yearString);
  const weekNumber = Number(weekNumberString);
  const parlayWeek = await getParlayWeekByYearAndWeek(year, weekNumber);
  if (!parlayWeek) throw new Error(`There's no parlay week here`);

  switch (action) {
    // Re-prices every game still to play, and adds what the board lacks.
    case 'updateLines': {
      // Any admin action takes the week from the automation for good.
      const ownedWeek = parlayWeek.autoManaged
        ? await updateParlayWeek({ ...parlayWeek, autoManaged: false })
        : parlayWeek;

      // The schedule comes first, from Sleeper, which costs nothing: playoff
      // matchups appear only once the bracket is set.
      try {
        await syncNflGameWeek(year, [weekNumber]);
      } catch (error) {
        return typedjson({
          message: `The schedule could not be synced from Sleeper: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
      const nflGames = await getWeekNflGames(year, weekNumber);
      if (nflGames.length === 0) {
        return typedjson({
          message: `Sleeper has no games for ${weekLabel(
            weekNumber,
          )} yet, so no lines were fetched.`,
        });
      }
      const odds = await fetchParlayLinesResult(year, weekNumber, nflGames, {
        parlayWeek: ownedWeek,
      });
      if (!odds.ok) {
        return typedjson({
          message: `Lines could not be fetched: ${parlayLinesFailureMessage(
            odds.reason,
          )}`,
        });
      }

      const { created, withdrawn } = await writeParlayWeekLines(
        ownedWeek,
        odds.lines,
        odds.scope,
      );
      const missing =
        odds.gamesWithoutLines > 0
          ? ` ${odds.gamesWithoutLines} ${
              odds.gamesWithoutLines === 1 ? 'game has' : 'games have'
            } no lines yet.`
          : '';
      const props =
        odds.propFailures > 0
          ? ` Props could not be fetched for ${odds.propFailures} ${
              odds.propFailures === 1 ? 'game' : 'games'
            }: ${odds.propFailureReason}`
          : '';
      return typedjson({
        message: `${created} lines added, ${withdrawn} withdrawn (${creditsMessage(
          odds.usage,
        )}).${missing}${props}`,
      });
    }
    case 'publishWeek': {
      // Members see the week the moment it opens, so it must have a board.
      const coverage = await getParlayLineCoverage(parlayWeek.id);
      if (coverage.length === 0) {
        return typedjson({
          message: 'Fetch lines before opening the week.',
        });
      }

      await updateParlayWeek({
        ...parlayWeek,
        isOpen: true,
        autoManaged: false,
      });

      return typedjson({ message: 'Week has been published' });
    }
    case 'scoreWeek': {
      // The same code the Monday-night automation runs, with the admin-only
      // safety of dropping games Sleeper no longer lists for the week.
      const { message } = await scoreParlayWeek(year, weekNumber, {
        removeStaleGames: true,
        byAdmin: true,
      });

      return typedjson({ message });
    }
  }

  return typedjson({ message: 'Nothing has happened.' });
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const currentSeason = await getCurrentSeason();
  if (!currentSeason) {
    throw new Error('No active season currently');
  }

  const now = new Date();
  const [parlayWeeks, newest, kickedOff, upcoming] = await Promise.all([
    getParlayWeeksByYear(currentSeason.year),
    getNewestParlayWeekForYear(currentSeason.year),
    getKickedOffNflWeeks(currentSeason.year, now),
    getUpcomingNflGameCounts(currentSeason.year, now),
  ]);
  const made = new Set(parlayWeeks.map(week => week.weekNumber));

  // The season's weeks, not made yet, that still have a game to bet on.
  // The pick starts on the next after the newest, or the first still to play.
  const newWeeks = Array.from(
    { length: SUPER_BOWL_WEEK },
    (_, i) => i + 1,
  ).filter(
    week =>
      parlayWeekRuns(currentSeason.year, week) &&
      !made.has(week) &&
      !kickedOff.has(week),
  );
  const after = newest?.weekNumber ?? 0;

  return typedjson({
    // What an update would cost: three credits for the game lines, and about
    // twelve for each game's props.
    parlayWeeks: parlayWeeks.map(week => ({
      ...week,
      updateCredits: 3 + 12 * (upcoming.get(week.weekNumber) ?? 0),
    })),
    newWeeks,
    nextWeek: newWeeks.find(week => week > after) ?? newWeeks[0],
  });
};

function WeekButton({
  week,
  action,
  label,
  confirm,
  variant,
}: {
  week: { year: number; weekNumber: number };
  action: string;
  label: string;
  confirm?: string;
  variant?: 'secondary';
}) {
  const navigation = useNavigation();
  return (
    <Form
      method='POST'
      onSubmit={event => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      <input type='hidden' name='weekNumber' value={week.weekNumber} />
      <input type='hidden' name='year' value={week.year} />
      <Button
        type='submit'
        name='_action'
        value={action}
        variant={variant}
        disabled={navigation.state !== 'idle'}
      >
        {label}
      </Button>
    </Form>
  );
}

export default function AdminParlayChallengeWeeks() {
  const { parlayWeeks, newWeeks, nextWeek } =
    useTypedLoaderData<typeof loader>();
  const actionData = useTypedActionData<typeof action>();
  const navigation = useNavigation();

  return (
    <Section
      title='Parlay Challenge Weeks'
      action={
        <Form method='POST' className='flex items-end gap-3'>
          <Field label='Week' className='w-40'>
            <NativeSelect name='newWeekNumber' defaultValue={nextWeek}>
              {newWeeks.map(week => (
                <option value={week} key={week}>
                  {weekLabel(week)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button
            type='submit'
            name='_action'
            value='createNewWeek'
            disabled={navigation.state !== 'idle' || newWeeks.length === 0}
          >
            Create Week
          </Button>
        </Form>
      }
    >
      {actionData?.message && (
        <Alert message={actionData.message} className='mb-6' />
      )}
      <Table
        headers={[
          'Week',
          'Open',
          'Scored',
          'Auto-managed',
          'Lines',
          'Publish',
          'Score',
        ]}
        primaryColumns={[5, 6]}
      >
        {parlayWeeks.map(parlayWeek => (
          <tr key={parlayWeek.id}>
            <td>
              <Link to={parlayWeek.id}>{weekLabel(parlayWeek.weekNumber)}</Link>
            </td>
            <td>{parlayWeek.isOpen ? 'Yes' : 'No'}</td>
            <td>{parlayWeek.isWeekScored ? 'Yes' : 'No'}</td>
            <td>{parlayWeek.autoManaged ? 'Yes' : 'No'}</td>
            <td>
              <WeekButton
                week={parlayWeek}
                action='updateLines'
                label='Update Lines'
                variant='secondary'
                confirm={
                  parlayWeek.isOpen
                    ? `${weekLabel(
                        parlayWeek.weekNumber,
                      )} is open and already has its odds. Only update them if something is wrong with the board: it changes the prices for new parlays and spends about ${
                        parlayWeek.updateCredits
                      } Odds API credits. Saved parlays keep their odds. Update anyway?`
                    : `This fetches odds for every game still to play, props included: about ${parlayWeek.updateCredits} Odds API credits. Fetch now?`
                }
              />
            </td>
            <td>
              <WeekButton
                week={parlayWeek}
                action='publishWeek'
                label='Open Week'
              />
            </td>
            <td>
              <WeekButton
                week={parlayWeek}
                action='scoreWeek'
                label='Score Week'
              />
            </td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}
