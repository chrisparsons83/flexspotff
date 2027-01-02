import {
  AFTER_LAST_KICKOFF,
  BEFORE_LAST_KICKOFF,
  seedDfsSeasonEnd,
} from '../../../test/fixtures/dfs-survivor-season-end';
import { getMemberWeek } from './week.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('DFS Survivor on the dashboard at the end of the season', () => {
  let seeded: Awaited<ReturnType<typeof seedDfsSeasonEnd>>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    seeded = await seedDfsSeasonEnd();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const dfsRow = async (now: Date, isOpenForDFSSurvivor = true) => {
    vi.setSystemTime(now);
    const { rows } = await getMemberWeek(seeded.userId, {
      ...seeded.season,
      isOpenForDFSSurvivor,
    });
    return rows.find(row => row.label === 'DFS Survivor');
  };

  it('prompts for week 17 while the game is open', async () => {
    expect((await dfsRow(BEFORE_LAST_KICKOFF))?.enterHref).toBe(
      '/games/dfs-survivor/entries?week=17',
    );
  });

  it('prompts for nothing once the current week is 18', async () => {
    expect(await dfsRow(AFTER_LAST_KICKOFF)).toBeUndefined();
  });

  it('prompts for nothing while the game is closed', async () => {
    expect(await dfsRow(BEFORE_LAST_KICKOFF, false)).toBeUndefined();
  });

  it('still says a lineup is in while the game is closed', async () => {
    await seeded.enterWeek17('monday');

    expect(await dfsRow(BEFORE_LAST_KICKOFF, false)).toMatchObject({
      entry: 'Entered',
      enterHref: null,
    });
  });

  it('still shows the projected score while the game is closed', async () => {
    await seeded.enterWeek17('sunday');
    await seeded.playSunday(21.5);

    expect(await dfsRow(BEFORE_LAST_KICKOFF, false)).toMatchObject({
      entry: '21.50 / 21.5',
      enterHref: null,
    });
  });

  it('keeps week 17’s projected score in week 18, until it is scored', async () => {
    await seeded.enterWeek17('sunday');
    await seeded.playSunday(21.5);

    expect(await dfsRow(AFTER_LAST_KICKOFF)).toMatchObject({
      entry: '21.50 / 21.5',
      enterHref: null,
    });

    await seeded.scoreWeek17();

    // The row stays for their season's standing, with nothing in the entry.
    expect(await dfsRow(AFTER_LAST_KICKOFF)).toMatchObject({
      entry: null,
      enterHref: null,
    });
  });
});
