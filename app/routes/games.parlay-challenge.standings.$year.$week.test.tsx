import { loader } from './games.parlay-challenge.standings.$year.$week';
import type { LoaderFunctionArgs } from '@remix-run/node';
import { describe, expect, it, vi } from 'vitest';
import * as parlayWeekModel from '~/models/parlayweek.server';

vi.mock('~/models/parlay.server');
vi.mock('~/models/parlayweek.server');

describe('games.parlay-challenge.standings.$year.$week', () => {
  it.each([
    ['2026', 'wild-card'],
    ['2026', '19.5'],
    ['this-year', '19'],
  ])('has no page at %s/%s, and does not look for one', async (year, week) => {
    const thrown = await loader({
      request: new Request('http://test/'),
      params: { year, week },
      context: {},
    } as LoaderFunctionArgs).catch(error => error);

    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(404);
    expect(parlayWeekModel.getParlayWeekByYearAndWeek).not.toHaveBeenCalled();
  });
});
