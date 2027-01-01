import { requireCurrentSeason } from './season.server';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { truncateDB } from '~/utils/vitest';

const makeSeason = (year: number, isCurrent: boolean) =>
  prisma.season.create({
    data: {
      year,
      isCurrent,
      isOpenForRegistration: false,
      isOpenForFSquared: false,
      registrationSize: 0,
    },
  });

describe('requireCurrentSeason', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('returns the season marked current', async () => {
    await makeSeason(2025, false);
    await makeSeason(2026, true);

    expect((await requireCurrentSeason()).year).toBe(2026);
  });

  it('is a 404 when no season is current', async () => {
    await makeSeason(2025, false);

    const response = await requireCurrentSeason().then(
      () => null,
      error => error,
    );

    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('No season set up yet');
  });
});
