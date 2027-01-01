import { saveDfsSurvivorLineup } from './lineup.server';
import type { DfsSurvivorSlot } from './slots';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '~/db.server';
import { createDfsSurvivorYear } from '~/models/dfssurvivoryear.server';
import { truncateDB } from '~/utils/vitest';

const YEAR = 2026;
/** Week 1 has been played; week 2's early game has kicked off. */
const NOW = new Date('2026-09-20T18:00:00Z');

/** Which teams meet in each week, and when. */
const GAMES = [
  { week: 1, home: 'KC', away: 'BUF', kickoff: '2026-09-13T17:00:00Z' },
  { week: 2, home: 'KC', away: 'DET', kickoff: '2026-09-20T17:00:00Z' },
  { week: 2, home: 'BUF', away: 'SF', kickoff: '2026-09-20T20:25:00Z' },
  { week: 3, home: 'KC', away: 'SF', kickoff: '2026-09-27T17:00:00Z' },
  { week: 3, home: 'BUF', away: 'DET', kickoff: '2026-09-27T17:00:00Z' },
];

const PLAYERS = {
  mahomes: { team: 'KC', position: 'QB' },
  allen: { team: 'BUF', position: 'QB' },
  purdy: { team: 'SF', position: 'QB' },
  love: { team: 'GB', position: 'QB' },
  cook: { team: 'BUF', position: 'RB' },
} as const;
type PlayerName = keyof typeof PLAYERS;

let userId: string;
const players = {} as Record<PlayerName, string>;
const games = new Map<string, string>();

const save = (
  week: number,
  slots: Partial<Record<DfsSurvivorSlot, PlayerName | ''>>,
  released: PlayerName[] = [],
  now = NOW,
) =>
  saveDfsSurvivorLineup({
    userId,
    year: YEAR,
    week,
    slots: new Map(
      Object.entries(slots).map(([slot, name]) => [
        slot as DfsSurvivorSlot,
        name ? players[name] : '',
      ]),
    ),
    released: new Set(released.map(name => players[name])),
    now,
  });

/** Every pick on file, as "week slot player". */
const saved = async () => {
  const entries = await prisma.dFSSurvivorUserEntry.findMany({
    include: { player: true },
    orderBy: [{ week: 'asc' }, { position: 'asc' }],
  });
  return entries.map(e => `${e.week} ${e.position} ${e.player.fullName}`);
};

/** A pick already on file, however the rules would see it now. */
const bank = (week: number, slot: DfsSurvivorSlot, name: PlayerName) =>
  prisma.dFSSurvivorUserEntry.create({
    data: {
      userId,
      year: YEAR,
      week,
      position: slot,
      playerId: players[name],
      nflGameId: games.get(`${week} ${PLAYERS[name].team}`)!,
    },
  });

beforeAll(async () => {
  await truncateDB();

  const teams = new Map<string, string>();
  for (const abbr of ['KC', 'BUF', 'DET', 'SF', 'GB']) {
    const team = await prisma.nFLTeam.create({
      data: { sleeperId: abbr, name: abbr, location: abbr, mascot: abbr },
    });
    teams.set(abbr, team.id);
  }
  for (const [index, game] of GAMES.entries()) {
    const { id } = await prisma.nFLGame.create({
      data: {
        sleeperGameId: `game-${index}`,
        status: 'pre_game',
        year: YEAR,
        week: game.week,
        gameStartTime: new Date(game.kickoff),
        homeTeamId: teams.get(game.home)!,
        awayTeamId: teams.get(game.away)!,
        homeTeamScore: 0,
        awayTeamScore: 0,
      },
    });
    games.set(`${game.week} ${game.home}`, id);
    games.set(`${game.week} ${game.away}`, id);
  }
  for (const name of Object.keys(PLAYERS) as PlayerName[]) {
    const { team, position } = PLAYERS[name];
    const player = await prisma.player.create({
      data: {
        sleeperId: name,
        firstName: '',
        lastName: name,
        fullName: name,
        position,
        nflTeam: team,
        currentNFLTeamId: teams.get(team)!,
      },
    });
    players[name] = player.id;
  }

  const user = await prisma.user.create({
    data: {
      discordId: '1',
      handle: 'member',
      discordName: 'Member',
      discordAvatar: '',
    },
  });
  userId = user.id;
  await createDfsSurvivorYear(userId, YEAR);
});

beforeEach(async () => {
  await prisma.dFSSurvivorUserEntry.deleteMany();
  await prisma.dFSSurvivorUserWeek.updateMany({ data: { isScored: false } });
});

describe('saveDfsSurvivorLineup', () => {
  it('saves the picks against their games', async () => {
    expect(await save(2, { QB1: 'allen', RB1: 'cook', TE: '' })).toEqual({
      message: 'Week 2 saved.',
    });

    expect(await saved()).toEqual(['2 QB1 allen', '2 RB1 cook']);
    const entry = await prisma.dFSSurvivorUserEntry.findFirst({
      where: { playerId: players.allen },
    });
    expect(entry?.nflGameId).toBe(games.get('2 BUF'));
  });

  it('refuses a week that has been scored', async () => {
    await prisma.dFSSurvivorUserWeek.updateMany({
      where: { year: YEAR, week: 2 },
      data: { isScored: true },
    });

    expect(await save(2, { QB1: 'allen' })).toEqual({
      error: 'Week 2 has already been scored',
    });
    expect(await saved()).toEqual([]);
  });

  it('refuses a week the member has no row for', async () => {
    expect(await save(18, { QB1: 'allen' })).toEqual({
      error: 'Week not found',
    });
  });

  it('refuses a player whose game has kicked off, and saves nothing else', async () => {
    expect(await save(2, { QB1: 'allen', QB2: 'mahomes' })).toEqual({
      error: "mahomes's game has already started.",
    });
    expect(await saved()).toEqual([]);
  });

  it('refuses to replace or clear a pick whose game has kicked off', async () => {
    await bank(2, 'QB1', 'mahomes');
    const locked = { error: 'QB1 is locked - that game has already started.' };

    expect(await save(2, { QB1: 'allen' })).toEqual(locked);
    expect(await save(2, { QB1: '' })).toEqual(locked);
    expect(await saved()).toEqual(['2 QB1 mahomes']);
  });

  it('leaves a pick past kickoff alone while saving the others', async () => {
    await bank(2, 'QB1', 'mahomes');

    expect(await save(2, { QB1: 'mahomes', QB2: 'allen' })).toEqual({
      message: 'Week 2 saved.',
    });
    expect(await saved()).toEqual(['2 QB1 mahomes', '2 QB2 allen']);
  });

  it('refuses a player already used in another week', async () => {
    await save(3, { QB1: 'allen' });

    expect(await save(2, { QB1: 'allen' })).toEqual({
      error:
        'allen is already used in week 3. Move them here to free up that slot.',
    });
    expect(await saved()).toEqual(['3 QB1 allen']);
  });

  it('moves a player from another week once the member agrees', async () => {
    await save(3, { QB1: 'allen', QB2: 'purdy' });

    expect(await save(2, { QB1: 'allen' }, ['allen'])).toEqual({
      message: 'Week 2 saved. 1 pick moved from another week.',
    });
    expect(await saved()).toEqual(['2 QB1 allen', '3 QB2 purdy']);
  });

  it('refuses the move once the other week’s game has kicked off', async () => {
    await bank(1, 'QB1', 'allen');

    expect(await save(2, { QB1: 'allen' }, ['allen'])).toEqual({
      error: "allen can't be moved - their week 1 game has already started.",
    });
    expect(await saved()).toEqual(['1 QB1 allen']);
  });

  it('clears a slot', async () => {
    await save(2, { QB1: 'allen', RB1: 'cook' });

    expect(await save(2, { QB1: '', RB1: 'cook' })).toEqual({
      message: 'Week 2 saved.',
    });
    expect(await saved()).toEqual(['2 RB1 cook']);
  });

  it('swaps two slots and replaces a third', async () => {
    await save(2, { QB1: 'allen', QB2: 'purdy' });

    await save(2, { QB1: 'purdy', QB2: 'allen', FLEX1: 'cook' });
    expect(await saved()).toEqual([
      '2 FLEX1 cook',
      '2 QB1 purdy',
      '2 QB2 allen',
    ]);
  });

  it('has nothing to do when nothing changed', async () => {
    await save(2, { QB1: 'allen' });

    expect(await save(2, { QB1: 'allen' })).toEqual({
      message: 'No changes to save.',
    });
  });

  it('refuses the same player twice, the wrong position and a bye', async () => {
    expect(await save(2, { QB1: 'allen', QB2: 'allen' })).toEqual({
      error: "The same player can't fill both QB1 and QB2.",
    });
    expect(await save(2, { RB1: 'allen' })).toEqual({
      error: "allen is a QB and can't fill RB1.",
    });
    expect(await save(2, { QB1: 'love' })).toEqual({
      error: 'love is on a bye in week 2.',
    });
    expect(await saved()).toEqual([]);
  });
});
