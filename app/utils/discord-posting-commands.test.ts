// Vitest only collects tests under app/, so the bot commands that check the
// switch themselves are tested from here.
import { execute as makePick } from '../../bot/commands/omni-make-pick';
import { execute as waiverReport } from '../../bot/commands/waiver-report';
import type { ChatInputCommandInteraction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as waiverReports from '~/libs/waiver-report.server';
import * as pickModel from '~/models/omnipick.server';
import * as playerModel from '~/models/omniplayer.server';
import * as omniSeasonModel from '~/models/omniseason.server';
import * as sportModel from '~/models/omnisport.server';
import * as omniTeamModel from '~/models/omniuserteam.server';
import * as userModel from '~/models/user.server';
import { SERVER_DISCORD_ADMIN_ROLE_ID } from '~/utils/constants';
import * as discordPosting from '~/utils/discord-posting';

vi.mock('~/db.server', () => ({ prisma: {} }));
vi.mock('~/libs/waiver-report.server');
vi.mock('~/models/omnipick.server');
vi.mock('~/models/omniplayer.server');
vi.mock('~/models/omniseason.server');
vi.mock('~/models/omnisport.server');
vi.mock('~/models/omniuserteam.server');
vi.mock('~/models/season.server');
vi.mock('~/models/user.server');
vi.mock('~/utils/discord-posting');

const setPosting = (on: boolean) =>
  vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(on);

describe('/omni-make-pick', () => {
  const send = vi.fn();

  const confirmPick = async () => {
    const confirmation = {
      customId: 'confirm',
      deferReply: vi.fn(),
      followUp: vi.fn(),
    };
    await makePick({
      user: { id: 'discord-1', toString: () => '<@discord-1>' },
      options: {
        getUser: () => null,
        getString: (name: string) => (name === 'sport' ? 'golfm' : 'player-1'),
      },
      deferReply: vi.fn(),
      followUp: vi.fn().mockResolvedValue({
        awaitMessageComponent: async () => confirmation,
      }),
      channel: { id: 'channel-1' },
      client: { channels: { fetch: async () => ({ send }) } },
    } as unknown as ChatInputCommandInteraction);
    return confirmation;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.mocked(sportModel.getActiveSports).mockResolvedValue([
      { id: 'golfm', name: 'Golf' },
    ] as never);
    vi.mocked(userModel.getUserByDiscordId).mockResolvedValue({
      id: 'user-1',
    } as never);
    vi.mocked(omniSeasonModel.getCurrentOmniSeason).mockResolvedValue({
      id: 'omni-1',
      hoursPerPick: 4,
    } as never);
    vi.mocked(playerModel.getPlayersAndAssociatedPick).mockResolvedValue([
      {
        id: 'player-1',
        displayName: 'A Golfer',
        sportId: 'golfm',
        draftPick: null,
      },
    ] as never);
    const team = { id: 'team-1', draftPicks: [] };
    vi.mocked(omniTeamModel.getOmniUserTeamByUserIdAndSeason).mockResolvedValue(
      team as never,
    );
    vi.mocked(omniTeamModel.getOmniUserTeamsBySeason).mockResolvedValue([
      team,
    ] as never);
    vi.mocked(pickModel.getNextOmniPickForTeam).mockResolvedValue({
      id: 'pick-1',
      pickNumber: 1,
    } as never);
    vi.mocked(pickModel.getLatestPickMade).mockResolvedValue({
      pickNumber: 1,
    } as never);
    vi.mocked(pickModel.getPickByPickNumber).mockResolvedValue(null);
  });

  it('saves the pick without announcing it while posting is off', async () => {
    setPosting(false);

    const confirmation = await confirmPick();

    expect(pickModel.updateDraftPick).toHaveBeenCalledWith(
      'pick-1',
      'player-1',
    );
    expect(confirmation.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Your pick has been entered.' }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('announces the pick in the channel while posting is on', async () => {
    setPosting(true);

    await confirmPick();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].content).toContain('A Golfer');
  });
});

describe('/waiver-report', () => {
  const runReport = async ({ preview }: { preview: boolean }) => {
    const editReply = vi.fn();
    await waiverReport({
      member: { roles: [SERVER_DISCORD_ADMIN_ROLE_ID] },
      options: {
        getBoolean: () => preview,
        getInteger: (name: string) => (name === 'week' ? 3 : 2026),
        getString: () => null,
      },
      deferReply: vi.fn(),
      editReply,
    } as unknown as ChatInputCommandInteraction);
    return editReply;
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(waiverReports.leagueWaiverChannelIds).mockResolvedValue({
      dragon: '123456789012345678',
    });
    vi.mocked(waiverReports.postWaiverReports).mockResolvedValue([]);
  });

  it('refuses to post while posting is off', async () => {
    setPosting(false);

    const editReply = await runReport({ preview: false });

    expect(waiverReports.postWaiverReports).not.toHaveBeenCalled();
    expect(editReply.mock.calls[0][0]).toContain('Discord posting is off');
  });

  it('still previews while posting is off', async () => {
    setPosting(false);

    await runReport({ preview: true });

    expect(waiverReports.postWaiverReports).toHaveBeenCalledWith(
      expect.objectContaining({ preview: true }),
    );
  });

  it('posts while posting is on', async () => {
    setPosting(true);

    await runReport({ preview: false });

    expect(waiverReports.postWaiverReports).toHaveBeenCalledWith(
      expect.objectContaining({ preview: false, week: 3, year: 2026 }),
    );
  });
});
