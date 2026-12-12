import {
  chooseD12LineupSource,
  lineupFromLeagueInfo,
  lineupFromStored,
  rosterOwnersFromStored,
  scoreD12Matchup,
  type StoredD12Lineup,
} from './plan';
import { describe, expect, it } from 'vitest';

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-10-08T17:00:00Z');

const storedLineup = (
  overrides: Partial<StoredD12Lineup> = {},
): StoredD12Lineup => ({
  rosterPositions: ['QB', 'RB', 'WR', 'FLEX'],
  bestBall: true,
  rosterOwners: { '1': 'owner-1', '2': 'owner-2' },
  refreshedAt: new Date(NOW.getTime() - HOUR),
  ...overrides,
});

const liveSource = (stored: StoredD12Lineup) =>
  chooseD12LineupSource({ stored, trigger: 'live', now: NOW });

describe('chooseD12LineupSource', () => {
  it('reads the stored settings while they are under a day old', () => {
    expect(liveSource(storedLineup())).toBe('stored');
  });

  it('fetches them again once they are older than a day', () => {
    expect(
      liveSource(
        storedLineup({ refreshedAt: new Date(NOW.getTime() - 24 * HOUR - 1) }),
      ),
    ).toBe('sleeper');
  });

  it('reads exactly a day old as still fresh', () => {
    expect(
      liveSource(
        storedLineup({ refreshedAt: new Date(NOW.getTime() - 24 * HOUR) }),
      ),
    ).toBe('stored');
  });

  it('fetches when nothing was ever stored', () => {
    expect(liveSource(storedLineup({ refreshedAt: null }))).toBe('sleeper');
  });

  it('fetches when the roster owners were never stored', () => {
    expect(liveSource(storedLineup({ rosterOwners: null }))).toBe('sleeper');
  });

  it('fetches when the stored roster owners are empty', () => {
    expect(liveSource(storedLineup({ rosterOwners: {} }))).toBe('sleeper');
  });

  it('always fetches for the weekly Full Sync', () => {
    expect(
      chooseD12LineupSource({
        stored: storedLineup(),
        trigger: 'full-sync',
        now: NOW,
      }),
    ).toBe('sleeper');
  });

  it('always fetches for an admin sync', () => {
    expect(
      chooseD12LineupSource({
        stored: storedLineup(),
        trigger: 'admin',
        now: NOW,
      }),
    ).toBe('sleeper');
  });
});

describe('rosterOwnersFromStored', () => {
  it('maps Sleeper roster IDs back to their owner IDs', () => {
    const owners = rosterOwnersFromStored({ '1': 'owner-1', '7': 'owner-7' });

    expect(owners.get(1)).toBe('owner-1');
    expect(owners.get(7)).toBe('owner-7');
    expect(owners.size).toBe(2);
  });
});

describe('scoreD12Matchup', () => {
  // A fetched best-ball league and the same settings read back from storage.
  const info = {
    name: 'Best Ball D12',
    roster_positions: ['QB', 'RB', 'WR', 'FLEX'],
    settings: { best_ball: 1 },
  };
  const fetched = lineupFromLeagueInfo(info);
  const stored = lineupFromStored(
    storedLineup({
      rosterPositions: info.roster_positions,
      bestBall: true,
    }),
  );
  const positionBySleeperId = new Map<string, string | null>([
    ['qb', 'QB'],
    ['rb1', 'RB'],
    ['rb2', 'RB'],
    ['wr1', 'WR'],
    ['wr2', 'WR'],
    ['te1', 'TE'],
  ]);
  fetched.positionBySleeperId = positionBySleeperId;
  stored.positionBySleeperId = positionBySleeperId;

  const matchup = {
    roster_id: 1,
    points: 10,
    matchup_id: null,
    starters: ['qb', 'rb1'],
    starters_points: [10, 0],
    players_points: {
      qb: 20,
      rb1: 5,
      rb2: 9,
      wr1: 12,
      wr2: 11,
      te1: 3,
    },
  };

  it('scores a best-ball league the same from stored settings as from fetched ones', () => {
    const fromFetched = scoreD12Matchup(matchup, fetched);
    const fromStored = scoreD12Matchup(matchup, stored);

    // The best four of the six: QB 20, RB 9, WR 12, FLEX WR 11.
    expect(fromStored).toEqual(fromFetched);
    expect(fromStored.points).toBe(52);
  });

  it('scores a league with no roster shape off the frozen starters', () => {
    const score = scoreD12Matchup(
      matchup,
      lineupFromStored(storedLineup({ rosterPositions: [], bestBall: true })),
    );

    expect(score.points).toBe(10);
  });
});
