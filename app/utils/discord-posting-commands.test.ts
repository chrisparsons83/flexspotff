// Vitest only collects tests under app/, so the bot commands that check the
// switch themselves are tested from here.
import { execute as waiverReport } from '../../bot/commands/waiver-report';
import type { ChatInputCommandInteraction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as waiverReports from '~/libs/waiver-report.server';
import { SERVER_DISCORD_ADMIN_ROLE_ID } from '~/utils/constants';
import * as discordPosting from '~/utils/discord-posting';

// Automocking still loads the real modules, which would open a database client.
vi.mock('~/db.server', () => ({ prisma: {} }));
vi.mock('~/libs/waiver-report.server');
vi.mock('~/models/season.server');
vi.mock('~/utils/discord-posting');

const setPosting = (on: boolean) =>
  vi.mocked(discordPosting.isDiscordPostingOn).mockReturnValue(on);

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
