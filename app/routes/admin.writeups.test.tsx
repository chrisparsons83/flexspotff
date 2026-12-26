import { action, loader } from './admin.writeups.$game.$week';
import { loader as indexLoader } from './admin.writeups._index';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { createRemixStub } from '@remix-run/testing';
import { render, screen } from '@testing-library/react';
import { deserializeRemix } from 'remix-typedjson';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WriteupEditor from '~/components/layout/writeups/WriteupEditor';
import type { WeeklyFigures } from '~/libs/writeups/figures';
import * as figuresModule from '~/libs/writeups/figures.server';
import * as postModule from '~/libs/writeups/post.server';
import * as weeksModule from '~/libs/writeups/weeks.server';
import * as seasonModel from '~/models/season.server';
import * as settingModel from '~/models/siteSetting.server';
import * as userModel from '~/models/user.server';
import * as writeupModel from '~/models/writeup.server';
import * as auth from '~/services/auth.server';
import { SERVER_DISCORD_PODCAST_ADMIN_ROLE_ID } from '~/utils/constants';
import * as discordPosting from '~/utils/discord-posting';

vi.mock('~/services/auth.server', () => ({
  authenticator: { isAuthenticated: vi.fn() },
  requireAdmin: vi.fn(),
}));
vi.mock('~/libs/writeups/figures.server');
vi.mock('~/libs/writeups/post.server');
vi.mock('~/libs/writeups/weeks.server');
vi.mock('~/models/season.server');
vi.mock('~/models/siteSetting.server');
vi.mock('~/models/user.server');
vi.mock('~/models/writeup.server');
vi.mock('~/utils/discord-posting');
vi.mock('../../bot/utils');
vi.mock('~/db.server', () => ({ prisma: {} }));

const WINNER = { discordId: '100000000000000001', name: 'Ann' };

const figures: WeeklyFigures = {
  game: 'LOCKS',
  year: 2026,
  week: 14,
  notReady: null,
  results: [
    { ...WINNER, userId: 'ann', username: null, rank: 1, score: 4, label: '4' },
  ],
  overall: [],
  breakdown: { kind: 'teams', rows: [] },
};

const args = (
  fields?: Record<string, string>,
  params = { game: 'locks-challenge', week: '14' },
) => {
  const body = fields && new FormData();
  for (const [key, value] of Object.entries(fields ?? {})) {
    body!.set(key, value);
  }
  return {
    request: new Request('http://localhost/admin/writeups', {
      method: body ? 'POST' : 'GET',
      body,
    }),
    params,
    context: {},
  } as LoaderFunctionArgs;
};

describe('admin writeups routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue({
      id: 'admin',
      discordRoles: [],
    } as never);
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(figuresModule.getWriteupFigures).mockResolvedValue({
      figures,
      picks: { game: 'LOCKS', picks: [] },
    });
    vi.mocked(writeupModel.writeupStage).mockReturnValue('draft');
    vi.mocked(writeupModel.writeupNamedMembers).mockReturnValue({});
    vi.mocked(postModule.getWriteupCheckedInDiscord).mockResolvedValue(null);
    vi.mocked(userModel.getUsers).mockResolvedValue([]);
    vi.mocked(settingModel.getSettingValues).mockResolvedValue({
      locksChannelId: '300000000000000001',
      adminAlertsChannelId: null,
    } as never);
    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(true);
    for (const run of [
      postModule.saveWriteup,
      postModule.postWriteup,
      postModule.sendTestWriteup,
      postModule.setWriteupSkipped,
    ]) {
      vi.mocked(run).mockResolvedValue({ status: 'success', message: 'Done.' });
    }
  });

  it('turns a podcast editor away from every loader and action', async () => {
    // The test env makes everyone an admin.
    const forceAdmin = process.env.FORCE_ADMIN;
    process.env.FORCE_ADMIN = 'off';
    const real = await vi.importActual<typeof auth>('~/services/auth.server');
    vi.mocked(auth.requireAdmin).mockImplementation(real.requireAdmin);
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue({
      id: 'editor',
      discordRoles: [SERVER_DISCORD_PODCAST_ADMIN_ROLE_ID],
    } as never);

    for (const request of [
      indexLoader(args()),
      loader(args()),
      ...['save', 'post', 'test', 'skip', 'unskip'].map(_action =>
        action(args({ _action, text: 'Hi' })),
      ),
    ]) {
      await expect(request).rejects.toMatchObject({ status: 403 });
    }
    process.env.FORCE_ADMIN = forceAdmin;
    expect(weeksModule.getWriteupOverview).not.toHaveBeenCalled();
    expect(postModule.postWriteup).not.toHaveBeenCalled();
    expect(postModule.sendTestWriteup).not.toHaveBeenCalled();
    expect(postModule.saveWriteup).not.toHaveBeenCalled();
    expect(postModule.setWriteupSkipped).not.toHaveBeenCalled();
  });

  it('has no page for a game or week that is not one', async () => {
    await expect(
      loader(args(undefined, { game: 'omni', week: '14' })),
    ).rejects.toMatchObject({ status: 404 });

    vi.mocked(figuresModule.getWriteupFigures).mockResolvedValue(null);
    await expect(loader(args())).rejects.toMatchObject({ status: 404 });
    await expect(action(args({ _action: 'save' }))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('posts what is in the box as the admin who pressed it', async () => {
    await action(
      args({ _action: 'post', text: 'One\r\nTwo', includeBreakdown: 'off' }),
    );

    expect(postModule.postWriteup).toHaveBeenCalledWith(
      { game: 'LOCKS', year: 2026, week: 14 },
      { text: 'One\nTwo', includeBreakdown: false },
      'admin',
    );
  });

  const load = async () =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    deserializeRemix<any>(await (await loader(args())).json());

  it('says why it cannot be posted or tested', async () => {
    expect(await load()).toMatchObject({
      postBlocked: null,
      testBlocked: 'No admin alerts channel is set, so a test cannot be sent.',
    });

    vi.mocked(settingModel.getSettingValues).mockResolvedValue({
      locksChannelId: null,
      adminAlertsChannelId: '300000000000000002',
    } as never);
    expect(await load()).toMatchObject({
      postBlocked: expect.stringContaining('No channel is set'),
      testBlocked: null,
    });

    vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(false);
    expect(await load()).toMatchObject({
      postBlocked: expect.stringContaining('posting is off'),
      testBlocked: expect.stringContaining('posting is off'),
    });
  });
});

describe('the writeup editor', () => {
  const renderEditor = (
    overrides: Partial<Parameters<typeof WriteupEditor>[0]> = {},
  ) => {
    const Stub = createRemixStub([
      {
        path: '/',
        Component: () => (
          <WriteupEditor
            text='Nice week'
            week={14}
            includeBreakdown
            hasBreakdown
            placeholders={{
              winner: { members: [WINNER] },
              leader: { reason: '{leader} has nobody to name.' },
            }}
            members={[]}
            embeds={{ withBreakdown: [], without: [] }}
            stage='draft'
            alreadyPinged={[]}
            postBlocked={null}
            testBlocked={null}
            {...overrides}
          />
        ),
      },
    ]);
    render(<Stub />);
  };

  it('will not post a placeholder with nobody to name', () => {
    renderEditor({ text: '{leader} leads' });

    expect(screen.getByRole('button', { name: 'Post' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      '{leader} has nobody to name.',
    );
  });

  it('previews the bold week above the text', () => {
    renderEditor();

    expect(
      screen.getByText('Week 14', { selector: 'strong' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Nice week/, { selector: 'p' }),
    ).toBeInTheDocument();
  });

  it('previews nothing written, with no week, when there is no text', () => {
    renderEditor({ text: '  ' });

    expect(screen.getByText('Nothing written yet.')).toBeInTheDocument();
    expect(screen.queryByText('Week 14')).not.toBeInTheDocument();
  });
});
