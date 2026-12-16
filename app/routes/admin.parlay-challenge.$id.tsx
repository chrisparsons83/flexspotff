import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { Form, useNavigation } from '@remix-run/react';
import {
  typedjson,
  useTypedActionData,
  useTypedLoaderData,
} from 'remix-typedjson';
import Alert from '~/components/ui/Alert';
import { Button } from '~/components/ui/button';
import { EmptyState } from '~/components/ui/empty-state';
import { Section } from '~/components/ui/section';
import { Table } from '~/components/ui/table';
import { formatAmerican } from '~/libs/parlay/odds';
import { weekLabel } from '~/libs/parlay/standings';
import {
  getPickedParlayLines,
  updateParlayLineResults,
} from '~/models/parlayline.server';
import { getParlayWeek, updateParlayWeek } from '~/models/parlayweek.server';
import { authenticator, requireAdmin } from '~/services/auth.server';

const HAND_RESULTS = ['WON', 'LOST', 'PUSH', 'VOID'] as const;
type HandResult = (typeof HAND_RESULTS)[number];
const RESULT_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  WON: 'Won',
  LOST: 'Lost',
  PUSH: 'Push',
  VOID: 'Void',
};
const isHandResult = (value: unknown): value is HandResult =>
  HAND_RESULTS.includes(value as HandResult);

export const action = async ({ params, request }: ActionFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const parlayWeek = params.id ? await getParlayWeek(params.id) : null;
  if (!parlayWeek) throw new Response('No such week', { status: 404 });

  const formData = await request.formData();
  const lineId = formData.get('lineId');
  const result = formData.get('result');
  if (typeof lineId !== 'string' || !isHandResult(result)) {
    return typedjson({ message: 'Form has not been formed correctly' });
  }

  const lines = await getPickedParlayLines(parlayWeek.id);
  const line = lines.find(line => line.id === lineId);
  if (!line) {
    return typedjson({ message: 'That line is not on a parlay this week.' });
  }

  await updateParlayLineResults([{ id: line.id, result }]);
  // Settling by hand is an admin action like any other: the week is theirs
  // to score from here.
  if (parlayWeek.autoManaged) {
    await updateParlayWeek({ ...parlayWeek, autoManaged: false });
  }

  return typedjson({
    message: `${line.groupLabel} ${
      line.label
    } settled as ${result.toLowerCase()}. Score the week when every line is settled.`,
  });
};

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const parlayWeek = params.id ? await getParlayWeek(params.id) : null;
  if (!parlayWeek) throw new Response('No such week', { status: 404 });

  const lines = await getPickedParlayLines(parlayWeek.id);

  return typedjson({
    parlayWeek,
    // Only a finished game's line can be settled; before then every line is
    // pending and none of them is the admin's to call. Settled lines are
    // listed too, so a misclick or a stat correction can be put right: Score
    // Week re-grades every parlay from its lines.
    finishedLines: lines
      .filter(line => line.nflGame.status === 'complete')
      .sort(
        (a, b) =>
          Number(b.result === 'PENDING') - Number(a.result === 'PENDING'),
      )
      .map(line => ({
        id: line.id,
        game: `${line.nflGame.awayTeam.sleeperId} @ ${line.nflGame.homeTeam.sleeperId}`,
        bet: `${line.groupLabel}: ${line.label}`,
        price: formatAmerican(line.priceAmerican),
        result: line.result,
      })),
    pickedLines: lines.length,
  });
};

export default function AdminParlayChallengeWeek() {
  const { parlayWeek, finishedLines, pickedLines } =
    useTypedLoaderData<typeof loader>();
  const actionData = useTypedActionData<typeof action>();
  const navigation = useNavigation();

  return (
    <Section
      title={`Parlay Challenge ${weekLabel(parlayWeek.weekNumber)}`}
      description={`${pickedLines} lines are on members' parlays. Once a game is over its lines are listed here: settle those the stats could not, or correct a result, then score the week again.`}
    >
      {actionData?.message && (
        <Alert message={actionData.message} className='mb-6' />
      )}
      {finishedLines.length === 0 ? (
        <EmptyState title='Nothing to settle' />
      ) : (
        <Table
          headers={['Game', 'Bet', 'Price', 'Result', 'Settle']}
          primaryColumns={[4]}
        >
          {finishedLines.map(line => (
            <tr key={line.id}>
              <td>{line.game}</td>
              <td>{line.bet}</td>
              <td>{line.price}</td>
              <td>{RESULT_LABEL[line.result]}</td>
              <td>
                <Form method='POST' className='flex flex-wrap gap-2'>
                  <input type='hidden' name='lineId' value={line.id} />
                  {HAND_RESULTS.map(result => (
                    <Button
                      key={result}
                      type='submit'
                      name='result'
                      value={result}
                      variant={line.result === result ? 'primary' : 'secondary'}
                      aria-pressed={line.result === result}
                      disabled={navigation.state !== 'idle'}
                    >
                      {RESULT_LABEL[result]}
                    </Button>
                  ))}
                </Form>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Section>
  );
}
