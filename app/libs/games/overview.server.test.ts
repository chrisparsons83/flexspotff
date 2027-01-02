import {
  AFTER_LAST_KICKOFF,
  BEFORE_LAST_KICKOFF,
  seedDfsSeasonEnd,
} from '../../../test/fixtures/dfs-survivor-season-end';
import { getGamesOverview } from './overview.server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('DFS Survivor on the games overview at the end of the season', () => {
  let seeded: Awaited<ReturnType<typeof seedDfsSeasonEnd>>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    seeded = await seedDfsSeasonEnd();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The card as a signed-in reader gets it. */
  const dfsCard = async (now: Date, isOpenForDFSSurvivor = true) => {
    vi.setSystemTime(now);
    const games = await getGamesOverview(
      { ...seeded.season, isOpenForDFSSurvivor },
      { signedIn: true, leaders: 3 },
    );
    return games.find(game => game.name === 'DFS Survivor');
  };

  it('links to week 17 and their entries before its last kickoff', async () => {
    expect(await dfsCard(BEFORE_LAST_KICKOFF)).toMatchObject({
      status: 'Week 17 open for picks',
      statusHref: '/games/dfs-survivor/entries?week=17',
      editHref: '/games/dfs-survivor/entries',
    });
  });

  it('says week 17 is locked, with no links, until it is scored', async () => {
    const card = await dfsCard(AFTER_LAST_KICKOFF);

    expect(card?.status).toBe('Week 17 locked');
    expect(card?.statusHref).toBeUndefined();
    expect(card?.editHref).toBeUndefined();
  });

  it('says week 17 is locked while the game is closed too', async () => {
    expect((await dfsCard(AFTER_LAST_KICKOFF, false))?.status).toBe(
      'Week 17 locked',
    );
  });

  it('runs through week 17, with no links, once it is scored', async () => {
    await seeded.scoreWeek17();

    const card = await dfsCard(AFTER_LAST_KICKOFF);

    expect(card?.status).toBe('Through week 17');
    expect(card?.statusHref).toBeUndefined();
    expect(card?.editHref).toBeUndefined();
  });
});
