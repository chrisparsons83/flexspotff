import * as botUtils from '../../bot/utils';
import { action } from './admin.omni.scoring';
import type { ActionFunctionArgs } from '@remix-run/node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as playerModel from '~/models/omniplayer.server';
import * as omniSeasonModel from '~/models/omniseason.server';
import * as sportModel from '~/models/omnisport.server';
import * as settingModel from '~/models/siteSetting.server';

vi.mock('~/services/auth.server', () => ({
  authenticator: { isAuthenticated: vi.fn() },
  requireAdmin: vi.fn(),
}));
vi.mock('../../bot/utils');
vi.mock('~/models/omniplayer.server');
vi.mock('~/models/omniscore.server');
vi.mock('~/models/omniseason.server');
vi.mock('~/models/omnisport.server');
vi.mock('~/models/siteSetting.server');
vi.mock('~/db.server', () => ({ prisma: {} }));

const CHANNEL = '123456789012345678';

const scorePoints = () => {
  const body = new FormData();
  body.set('_action', 'updatePoints');
  body.set('sportId', 'golf');
  body.set('player-1--pointsAdded', '10');
  return action({
    request: new Request('http://localhost/admin/omni/scoring', {
      method: 'POST',
      body,
    }),
    params: {},
    context: {},
  } as ActionFunctionArgs);
};

const setSettings = (omniChannelId: string | null, omniRoleId: string | null) =>
  vi
    .mocked(settingModel.getSettingValues)
    .mockResolvedValue({ omniChannelId, omniRoleId } as never);

const postedMessage = () =>
  vi.mocked(botUtils.sendMessageToChannel).mock.calls[0][0];

describe('omni scoring announcements', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(omniSeasonModel.getOmniSeason).mockResolvedValue({
      id: 'omni-1',
    } as never);
    vi.mocked(sportModel.getActiveSports).mockResolvedValue([
      { id: 'golf', name: 'Golf', emoji: 'G' },
    ] as never);
    vi.mocked(playerModel.getPlayersAndAssociatedPick).mockResolvedValue([
      {
        id: 'player-1',
        displayName: 'A Golfer',
        pointsScored: 5,
        draftPick: { team: { user: { discordId: '111' } } },
      },
    ] as never);
  });

  it('posts to the omni channel and pings the omni role', async () => {
    setSettings(CHANNEL, '223456789012345678');

    await scorePoints();

    expect(postedMessage().channelId).toBe(CHANNEL);
    expect(postedMessage().messageData.content).toBe(
      'Scoring update for <@&223456789012345678>',
    );
  });

  it('pings nobody when no role is set', async () => {
    setSettings(CHANNEL, null);

    await scorePoints();

    expect(postedMessage().messageData.content).toBe(
      'Scoring update for everyone',
    );
  });

  it('saves the scores and posts nothing when no channel is set', async () => {
    setSettings(null, null);

    await scorePoints();

    expect(playerModel.updateOmniPlayer).toHaveBeenCalledWith({
      id: 'player-1',
      pointsScored: 15,
      isComplete: false,
    });
    expect(botUtils.sendMessageToChannel).not.toHaveBeenCalled();
  });
});
