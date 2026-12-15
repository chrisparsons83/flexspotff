import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { Form, useNavigation } from '@remix-run/react';
import {
  typedjson,
  useTypedActionData,
  useTypedLoaderData,
} from 'remix-typedjson';
import type { EmbedPreview } from '~/components/layout/writeups/WriteupEditor';
import WriteupEditor from '~/components/layout/writeups/WriteupEditor';
import WriteupStats from '~/components/layout/writeups/WriteupStats';
import Alert from '~/components/ui/Alert';
import LocalDateTime from '~/components/ui/LocalDateTime';
import { toSelectableMember } from '~/components/ui/MemberSelect';
import { Button } from '~/components/ui/button';
import { Link } from '~/components/ui/link';
import { Section } from '~/components/ui/section';
import { buildWriteupEmbeds } from '~/libs/writeups/embeds.server';
import type { WriteupFigures } from '~/libs/writeups/figures';
import { resolvePlaceholder } from '~/libs/writeups/figures';
import { getWriteupFigures } from '~/libs/writeups/figures.server';
import { WRITEUP_GAMES, writeupGameFromSlug } from '~/libs/writeups/games';
import type { WriteupResult } from '~/libs/writeups/post.server';
import {
  getWriteupCheckedInDiscord,
  postWriteup,
  saveWriteup,
  sendTestWriteup,
  setWriteupSkipped,
} from '~/libs/writeups/post.server';
import type { Placeholder, PlaceholderState } from '~/libs/writeups/text';
import { isDiscordId } from '~/libs/writeups/text';
import { getCurrentSeason } from '~/models/season.server';
import { getSettingValues } from '~/models/siteSetting.server';
import { getUsers } from '~/models/user.server';
import { writeupNamedMembers } from '~/models/writeup.server';
import { authenticator, requireAdmin } from '~/services/auth.server';
import { isDiscordPostingOn } from '~/utils/discord-posting';
import type { RouteHandle } from '~/utils/route-handle';

export const handle: RouteHandle = {
  title: ({ params }) => {
    const game = writeupGameFromSlug(params.game);
    return game && `${WRITEUP_GAMES[game].label} Week ${params.week}`;
  },
};

/** The writeup an address is for, with the week's figures. */
async function findWeek(params: LoaderFunctionArgs['params']) {
  const game = writeupGameFromSlug(params.game);
  const week = Number(params.week);
  const season = await getCurrentSeason();
  const loaded =
    game && season && Number.isInteger(week)
      ? await getWriteupFigures(game, season.year, week)
      : null;
  if (!game || !season || !loaded) {
    throw new Response('There is no such week to write up.', { status: 404 });
  }
  return { key: { game, year: season.year, week }, ...loaded };
}

export const action = async ({ params, request }: ActionFunctionArgs) => {
  // The admin layout only requires an editor, and layout loaders do not guard
  // child actions, so this has to check for admin itself.
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const { key } = await findWeek(params);
  const formData = await request.formData();
  const draft = {
    // A form sends every line break as two characters, which Discord would
    // count against the message's length.
    text: String(formData.get('text') ?? '').replace(/\r\n?/g, '\n'),
    includeBreakdown: formData.get('includeBreakdown') !== 'off',
  };

  const run = (): Promise<WriteupResult> => {
    switch (formData.get('_action')) {
      case 'save':
        return saveWriteup(key, draft);
      case 'post':
        return postWriteup(key, draft, user.id);
      case 'test':
        return sendTestWriteup(key, draft);
      case 'skip':
        return setWriteupSkipped(key, true);
      case 'unskip':
        return setWriteupSkipped(key, false);
    }
    throw new Response('Unknown action', { status: 400 });
  };
  return typedjson<WriteupResult>(await run());
};

const embedPreviews = (
  figures: WriteupFigures,
  includeBreakdown: boolean,
): EmbedPreview[] =>
  buildWriteupEmbeds(figures, { includeBreakdown }).map(({ data }) => ({
    title: data.title ?? '',
    description: data.description ?? '',
  }));

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: '/login',
  });
  requireAdmin(user);

  const { key, figures, picks } = await findWeek(params);
  const { label, channelSetting } = WRITEUP_GAMES[key.game];
  const [writeup, members, settings] = await Promise.all([
    getWriteupCheckedInDiscord(key),
    getUsers(),
    getSettingValues([channelSetting, 'adminAlertsChannelId']),
  ]);

  const named = writeupNamedMembers(writeup);
  const placeholder = (name: Placeholder): PlaceholderState => {
    const already = named[name];
    return already ? { members: already } : resolvePlaceholder(figures, name);
  };
  const postingOff = isDiscordPostingOn()
    ? null
    : 'Discord posting is off here, so nothing can be sent.';

  return typedjson({
    key,
    label,
    figures,
    picks,
    writeup: {
      text: writeup?.text ?? '',
      includeBreakdown: writeup?.includeBreakdown ?? true,
      isSkipped: writeup?.state === 'SKIPPED',
      isPosted: writeup?.state === 'POSTED' && !writeup.messagesGone,
      messagesGone: writeup?.messagesGone ?? false,
      isPartlyPosted:
        writeup?.state === 'DRAFT' && writeup.messageIds.length > 0,
      postedAt: writeup?.state === 'POSTED' ? writeup.postedAt : null,
      postedBy: writeup?.postedBy?.discordName ?? null,
    },
    placeholders: {
      winner: placeholder('winner'),
      leader: key.game === 'SURVIVOR' ? null : placeholder('leader'),
    },
    members: members
      .filter(member => isDiscordId(member.discordId))
      .map(member => ({
        ...toSelectableMember(member),
        discordId: member.discordId,
      })),
    embeds: {
      withBreakdown: embedPreviews(figures, true),
      without: embedPreviews(figures, false),
    },
    postBlocked:
      postingOff ??
      (settings[channelSetting]
        ? figures.notReady
        : `No channel is set for ${label}, so it can be drafted but not posted. Set one on the Settings page.`),
    testBlocked:
      postingOff ??
      (settings.adminAlertsChannelId
        ? null
        : 'No admin alerts channel is set, so a test cannot be sent.'),
  });
};

export default function AdminWriteup() {
  const {
    key,
    label,
    figures,
    picks,
    writeup,
    placeholders,
    members,
    embeds,
    postBlocked,
    testBlocked,
  } = useTypedLoaderData<typeof loader>();
  const result = useTypedActionData<typeof action>();
  const navigation = useNavigation();

  return (
    <Section
      title={`${label}, Week ${key.week}`}
      description={
        writeup.postedAt && (
          <>
            Posted <LocalDateTime value={writeup.postedAt} />
            {writeup.postedBy && ` by ${writeup.postedBy}`}.
          </>
        )
      }
      action={<Link to='/admin/writeups'>All Writeups</Link>}
    >
      {result && (
        <Alert
          message={result.message}
          status={result.status}
          className='mb-6'
        />
      )}
      {writeup.messagesGone && (
        <Alert
          message='The messages were deleted in Discord. You can post it again.'
          status='warning'
          className='mb-6'
        />
      )}
      {writeup.isPartlyPosted && !writeup.messagesGone && (
        <Alert
          message='Only some of this writeup was posted before Discord stopped accepting it.'
          status='warning'
          className='mb-6'
        />
      )}
      <div className='grid gap-x-8 gap-y-16 lg:grid-cols-2'>
        <div className='min-w-0'>
          {writeup.isSkipped ? (
            <Form method='POST' className='grid justify-items-start gap-4'>
              <p>This week is skipped, so it gets no writeup.</p>
              <Button
                type='submit'
                name='_action'
                value='unskip'
                disabled={navigation.state !== 'idle'}
              >
                Unskip
              </Button>
            </Form>
          ) : (
            <WriteupEditor
              key={`${key.game} ${key.week}`}
              text={writeup.text}
              includeBreakdown={writeup.includeBreakdown}
              hasBreakdown={key.game !== 'SURVIVOR'}
              placeholders={placeholders}
              members={members}
              embeds={embeds}
              isPosted={writeup.isPosted}
              messagesGone={writeup.messagesGone}
              isPartlyPosted={writeup.isPartlyPosted}
              postBlocked={postBlocked}
              testBlocked={testBlocked}
            />
          )}
        </div>
        <div className='min-w-0'>
          <WriteupStats figures={figures} picks={picks} />
        </div>
      </div>
    </Section>
  );
}
