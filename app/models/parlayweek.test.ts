import { writeParlayWeekLines } from './parlayweek.server';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { americanToDecimal } from '~/libs/parlay/odds';
import { truncateDB } from '~/utils/vitest';

const KICKOFF = new Date('2030-10-13T17:00:00Z');

async function board() {
  const team = (name: string, sleeperId: string) =>
    prisma.nFLTeam.create({
      data: { sleeperId, name, location: name, mascot: name },
    });
  const [home, away, home2, away2] = await Promise.all([
    team('Dallas Cowboys', 'DAL'),
    team('Tampa Bay Buccaneers', 'TB'),
    team('Miami Dolphins', 'MIA'),
    team('Buffalo Bills', 'BUF'),
  ]);
  const game = (
    sleeperGameId: string,
    homeTeamId: string,
    awayTeamId: string,
  ) =>
    prisma.nFLGame.create({
      data: {
        sleeperGameId,
        status: 'pre_game',
        gameStartTime: KICKOFF,
        year: 2030,
        week: 6,
        homeTeamId,
        awayTeamId,
        homeTeamScore: 0,
        awayTeamScore: 0,
      },
    });
  const games = [
    await game('g1', home.id, away.id),
    await game('g2', home2.id, away2.id),
  ];
  const week = await prisma.parlayWeek.create({
    data: { year: 2030, weekNumber: 6, autoManaged: false },
  });
  const input = (
    nflGameId: string,
    selection: string,
    priceAmerican: number,
  ) => ({
    nflGameId,
    oddsApiEventId: `event-${nflGameId}`,
    bookmaker: 'draftkings',
    market: 'h2h',
    selection,
    playerName: null,
    playerId: null,
    playerTeam: null,
    point: null,
    priceAmerican,
    group: `${nflGameId}-h2h`,
    groupLabel: 'Moneyline',
    label: selection,
  });
  const offered = [
    input(games[0].id, 'Dallas Cowboys', -150),
    input(games[1].id, 'Miami Dolphins', 120),
  ];
  await writeParlayWeekLines(week, offered, {
    gameLines: games.map(g => g.id),
    props: [],
  });
  const lines = await prisma.parlayLine.findMany({
    where: { parlayWeekId: week.id },
    orderBy: { selection: 'asc' },
  });
  const user = await prisma.user.create({
    data: {
      discordId: 'tester',
      handle: 'tester',
      discordName: 'Tester',
      discordAvatar: '',
      discordRoles: [],
    },
  });
  const parlay = (slot: number, result: 'PENDING' | 'WON') =>
    prisma.parlay.create({
      data: {
        userId: user.id,
        parlayWeekId: week.id,
        slot,
        decimalOdds: americanToDecimal(-150) * americanToDecimal(120),
        locksAt: KICKOFF,
        result,
        legs: { create: lines.map(line => ({ lineId: line.id })) },
      },
    });
  return {
    week,
    games,
    offered,
    lines,
    pending: await parlay(1, 'PENDING'),
    scored: await parlay(2, 'WON'),
  };
}

describe('writeParlayWeekLines', () => {
  beforeEach(async () => {
    await truncateDB();
  });

  it('moves a re-priced line in place, and the unscored parlays on it', async () => {
    const { week, games, offered, lines, pending, scored } = await board();

    const result = await writeParlayWeekLines(
      week,
      [offered[0], { ...offered[1], priceAmerican: 150 }],
      { gameLines: games.map(g => g.id), props: [] },
    );

    expect(result).toMatchObject({
      repriced: 1,
      repricedParlays: 1,
      created: 0,
      withdrawn: 0,
    });
    const miami = await prisma.parlayLine.findUnique({
      where: { id: lines[1].id },
    });
    expect(miami).toMatchObject({ priceAmerican: 150, isWithdrawn: false });
    const after = await prisma.parlay.findUnique({ where: { id: pending.id } });
    expect(after?.decimalOdds).toBeCloseTo(
      americanToDecimal(-150) * americanToDecimal(150),
      6,
    );
    // A scored parlay was paid at the prices it was graded on.
    const graded = await prisma.parlay.findUnique({ where: { id: scored.id } });
    expect(graded?.decimalOdds).toBe(scored.decimalOdds);
  });

  it('leaves the price alone on a game the fetch did not cover', async () => {
    const { week, games, offered, lines, pending } = await board();

    const result = await writeParlayWeekLines(
      week,
      [{ ...offered[1], priceAmerican: 150 }],
      { gameLines: [games[0].id], props: [] },
    );

    expect(result.repriced).toBe(0);
    const miami = await prisma.parlayLine.findUnique({
      where: { id: lines[1].id },
    });
    expect(miami?.priceAmerican).toBe(120);
    const after = await prisma.parlay.findUnique({ where: { id: pending.id } });
    expect(after?.decimalOdds).toBe(pending.decimalOdds);
  });
});
