import { getAdminTasks } from './home.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '~/db.server';
import * as weeksModule from '~/libs/writeups/weeks.server';
import { truncateDB } from '~/utils/vitest';

vi.mock('~/libs/writeups/weeks.server');

describe('the admin home page’s writeups row', () => {
  beforeEach(async () => {
    await truncateDB();
    await prisma.season.create({
      data: {
        year: 2026,
        isCurrent: true,
        isOpenForRegistration: false,
        isOpenForFSquared: false,
        registrationSize: 60,
      },
    });
  });

  const writeupsRow = async (
    progress: Awaited<ReturnType<typeof weeksModule.getWriteupProgress>>,
  ) => {
    vi.mocked(weeksModule.getWriteupProgress).mockResolvedValue(progress);
    return (await getAdminTasks()).tasks.find(
      task => task.href === '/admin/writeups',
    );
  };

  it('counts the writeups done, and goes away when they all are', async () => {
    expect(await writeupsRow({ week: 14, done: 3, total: 5 })).toMatchObject({
      title: 'Week 14 writeups',
      detail: '3 of 5 posted.',
    });
    expect(await writeupsRow({ week: 14, done: 5, total: 5 })).toBeUndefined();
    expect(await writeupsRow(null)).toBeUndefined();
  });
});
