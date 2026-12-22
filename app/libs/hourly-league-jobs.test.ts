import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bestBallSync from '~/libs/best-ball/sync.server';
import * as guillotineSync from '~/libs/guillotine/sync.server';
import * as jobRunner from '~/libs/job-runner.server';
import * as nflGameModel from '~/models/nflgame.server';
import * as seasonModel from '~/models/season.server';
import { SCHEDULED_JOBS } from '~/utils/jobs';

vi.mock('~/libs/job-runner.server', () => ({ runJob: vi.fn() }));
vi.mock('~/libs/guillotine/sync.server');
vi.mock('~/libs/best-ball/sync.server');
vi.mock('~/models/nflgame.server');
vi.mock('~/models/season.server');

type JobBody = () => Promise<{ success?: boolean; message?: string } | void>;
type JobName = 'sync-guillotine' | 'sync-best-ball';

/** The body each job module hands to runJob, captured when it is imported. */
const bodies = new Map<string, JobBody>();

beforeAll(async () => {
  vi.mocked(jobRunner.runJob).mockImplementation(async (name, body) => {
    bodies.set(name, body as JobBody);
  });
  await import('../../jobs/sync-guillotine');
  await import('../../jobs/sync-best-ball');
});

function bodyFor(name: JobName) {
  const body = bodies.get(name);
  if (!body) throw new Error(`No job body captured for ${name}`);
  return body;
}

const setGamesInProgress = (count: number) =>
  vi.mocked(nflGameModel.getActiveNflGames).mockResolvedValue({
    _count: { id: count },
  } as never);

describe('hourly guillotine and best ball jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(seasonModel.getCurrentSeason).mockResolvedValue({
      year: 2026,
    } as never);
    vi.mocked(guillotineSync.syncActiveGuillotineLeagues).mockResolvedValue([]);
    vi.mocked(bestBallSync.syncActiveBestBallLeagues).mockResolvedValue([]);
    setGamesInProgress(0);
  });

  it('skips the guillotine job while games are in progress', async () => {
    setGamesInProgress(2);

    const result = await bodyFor('sync-guillotine')();

    expect(guillotineSync.syncActiveGuillotineLeagues).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      message:
        'Skipped: 2 NFL games are in progress, so the score monitor is keeping every league current.',
    });
  });

  it('skips the best ball job while games are in progress', async () => {
    setGamesInProgress(1);

    const result = await bodyFor('sync-best-ball')();

    expect(bestBallSync.syncActiveBestBallLeagues).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: true,
      message:
        'Skipped: 1 NFL game is in progress, so the score monitor is keeping every league current.',
    });
  });

  it('syncs the guillotine leagues when no game is in progress', async () => {
    const result = await bodyFor('sync-guillotine')();

    expect(guillotineSync.syncActiveGuillotineLeagues).toHaveBeenCalledWith(
      2026,
      { trigger: 'hourly' },
    );
    expect(result).toEqual({
      message: 'Guillotine leagues synced for 2026',
      errors: [],
    });
  });

  it('syncs the best ball league when no game is in progress', async () => {
    const result = await bodyFor('sync-best-ball')();

    expect(bestBallSync.syncActiveBestBallLeagues).toHaveBeenCalledWith(2026, {
      trigger: 'hourly',
    });
    expect(result).toEqual({
      message: 'Best ball league synced for 2026',
      errors: [],
    });
  });

  it('says it stands down during games in both job descriptions', () => {
    for (const name of ['sync-guillotine', 'sync-best-ball'] as const) {
      const description = SCHEDULED_JOBS.find(
        job => job.name === name,
      )?.description;

      expect(description).toMatch(/stands down while games are live/i);
    }
  });
});
