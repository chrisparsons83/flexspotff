import AdminSettingsPage, { action, loader } from './admin.settings';
import type { ActionFunctionArgs } from '@remix-run/node';
import { createRemixStub } from '@remix-run/testing';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminAlerts from '~/libs/admin-alerts.server';
import * as settingModel from '~/models/siteSetting.server';
import * as auth from '~/services/auth.server';

vi.mock('~/services/auth.server', () => ({
  authenticator: { isAuthenticated: vi.fn() },
  requireAdmin: vi.fn(),
}));
vi.mock('~/libs/admin-alerts.server');
vi.mock('~/models/siteSetting.server', async () => ({
  ...(await vi.importActual<typeof settingModel>(
    '~/models/siteSetting.server',
  )),
  setSetting: vi.fn(),
  getSettings: vi.fn(),
}));
vi.mock('~/db.server', () => ({ prisma: {} }));

const admin = { id: 'user-admin', discordName: 'Admin' };

const post = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return {
    request: new Request('http://localhost/admin/settings', {
      method: 'POST',
      body,
    }),
    params: {},
    context: {},
  } as ActionFunctionArgs;
};

describe('admin settings action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue(
      admin as never,
    );
  });

  it('checks for an admin before doing anything', async () => {
    vi.mocked(auth.requireAdmin).mockImplementationOnce(() => {
      throw new Response('Forbidden', { status: 403 });
    });

    await expect(
      action(
        post({ key: 'adminAlertsChannelId', value: '1', _action: 'save' }),
      ),
    ).rejects.toBeInstanceOf(Response);
    expect(settingModel.setSetting).not.toHaveBeenCalled();
  });

  it('saves a valid channel ID against the admin who set it', async () => {
    await action(
      post({
        key: 'adminAlertsChannelId',
        value: ' 123456789012345678 ',
        _action: 'save',
      }),
    );

    expect(settingModel.setSetting).toHaveBeenCalledWith(
      'adminAlertsChannelId',
      '123456789012345678',
      'user-admin',
    );
  });

  it('rejects something that is not a Discord ID', async () => {
    const response = await action(
      post({ key: 'adminAlertsChannelId', value: '#admin', _action: 'save' }),
    );

    expect(settingModel.setSetting).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).toContain('17 to 20 digits');
  });

  it('rejects a Sleeper ID that is not a number', async () => {
    const response = await action(
      post({ key: 'sleeperAdminId', value: 'ffdiscord', _action: 'save' }),
    );

    expect(settingModel.setSetting).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).toContain('digits only');
  });

  it.each(['omniRoleId', 'galaxyWaiverChannelId', 'galaxyRoleId'])(
    'saves %s',
    async key => {
      await action(post({ key, value: '123456789012345678', _action: 'save' }));

      expect(settingModel.setSetting).toHaveBeenCalledWith(
        key,
        '123456789012345678',
        'user-admin',
      );
    },
  );

  it('says so when a test message was not sent', async () => {
    vi.mocked(adminAlerts.postAdminAlert).mockResolvedValue({
      status: 'skipped',
      reason: 'Discord posting is off',
    });

    const response = await action(
      post({
        key: 'omniChannelId',
        value: '123456789012345678',
        _action: 'test',
      }),
    );

    const body = JSON.stringify(await response.json());
    expect(body).toContain('Discord posting is off');
    expect(body).toContain('error');
  });

  it('only sends test messages to channels', async () => {
    await expect(
      action(
        post({
          key: 'omniRoleId',
          value: '123456789012345678',
          _action: 'test',
        }),
      ),
    ).rejects.toBeInstanceOf(Response);
    expect(adminAlerts.postAdminAlert).not.toHaveBeenCalled();
  });

  it('clears the setting when the box is emptied', async () => {
    await action(
      post({ key: 'adminAlertsChannelId', value: '', _action: 'save' }),
    );

    expect(settingModel.setSetting).toHaveBeenCalledWith(
      'adminAlertsChannelId',
      '',
      'user-admin',
    );
  });

  it.each(['DATABASE_URL', 'constructor', 'toString'])(
    'refuses %s, which is not a known setting',
    async key => {
      await expect(
        action(post({ key, value: 'x', _action: 'save' })),
      ).rejects.toBeInstanceOf(Response);
      expect(settingModel.setSetting).not.toHaveBeenCalled();
    },
  );

  it('sends a test message to the channel in the box without saving it', async () => {
    vi.mocked(adminAlerts.postAdminAlert).mockResolvedValue({
      status: 'posted',
      messages: 1,
    });

    await action(
      post({
        key: 'adminAlertsChannelId',
        value: '123456789012345678',
        _action: 'test',
      }),
    );

    expect(adminAlerts.postAdminAlert).toHaveBeenCalledWith(
      expect.stringContaining('Test message'),
      '123456789012345678',
    );
    expect(settingModel.setSetting).not.toHaveBeenCalled();
  });
});

describe('admin settings page', () => {
  const renderPage = async () => {
    const Page = createRemixStub([
      { path: '/admin/settings', Component: AdminSettingsPage, loader },
    ]);
    render(<Page initialEntries={['/admin/settings']} />);
    await screen.findByRole('heading', { name: 'Channels' });
  };

  const field = (name: string) =>
    screen.getByLabelText(name, { selector: 'input' });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth.authenticator.isAuthenticated).mockResolvedValue(
      admin as never,
    );
    vi.mocked(settingModel.getSettings).mockResolvedValue([]);
  });

  it('gives every league a waiver channel and a role', async () => {
    await renderPage();

    for (const league of [
      'Admiral',
      'Champions',
      'Dragon',
      'Galaxy',
      'Monarch',
    ]) {
      expect(field(`${league} Waiver Channel ID`)).toHaveValue('');
      expect(field(`${league} Role ID`)).toHaveValue('');
    }
  });

  it('shows who last changed a setting', async () => {
    vi.mocked(settingModel.getSettings).mockResolvedValue([
      {
        key: 'omniRoleId',
        value: '123456789012345678',
        updatedAt: new Date(),
        updatedById: 'user-2',
        updatedBy: { discordName: 'Someone' },
      },
    ]);

    await renderPage();

    expect(field('Omni Role ID')).toHaveValue('123456789012345678');
    expect(screen.getByText(/Last changed .* by Someone/)).toBeInTheDocument();
  });

  it('says when Discord posting is off', async () => {
    await renderPage();

    expect(screen.getByText(/Discord posting is off here/)).toBeInTheDocument();
  });
});
