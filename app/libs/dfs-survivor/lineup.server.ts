import { isCurrentDefenseOrNotDefense } from './picker';
import { type DfsSurvivorSlot, SLOT_POSITIONS } from './slots';
import {
  getDfsSurvivorEntriesInOtherWeeks,
  updateDfsSurvivorLineup,
} from '~/models/dfssurvivoruserentry.server';
import { getDfsSurvivorWeekForUser } from '~/models/dfssurvivorweek.server';
import { getNflGameById, getWeekNflGames } from '~/models/nflgame.server';
import { getPlayersWithTeamsByIds } from '~/models/players.server';

export type SaveLineupResult = { message?: string; error?: string };

/**
 * Saves a member's changes to one week's lineup, or says why it can't.
 *
 * Either every change is saved or none is: one slot that breaks a rule refuses
 * the whole submission. A slot left as it was is never checked, so a pick whose
 * game has started does not block changes to the others.
 */
export async function saveDfsSurvivorLineup({
  userId,
  year,
  week,
  slots,
  released,
  now,
}: {
  userId: string;
  year: number;
  week: number;
  /** The player picked for each slot, or '' to clear it. */
  slots: Map<DfsSurvivorSlot, string>;
  /** Players the member agreed to move here out of another week. */
  released: Set<string>;
  now: Date;
}): Promise<SaveLineupResult> {
  const savedWeek = await getDfsSurvivorWeekForUser(userId, year, week);

  if (!savedWeek) {
    return { error: 'Week not found' };
  }
  if (savedWeek.isScored) {
    return {
      error: `Week ${week} has already been scored`,
    };
  }

  const selectedIds = [...slots.values()].filter(Boolean);

  // Same player in two slots of the same week.
  const seen = new Map<string, DfsSurvivorSlot>();
  for (const [slot, playerId] of slots) {
    if (!playerId) continue;
    const other = seen.get(playerId);
    if (other) {
      return {
        error: `The same player can't fill both ${other} and ${slot}.`,
      };
    }
    seen.set(playerId, slot);
  }

  const [players, games] = await Promise.all([
    getPlayersWithTeamsByIds(selectedIds),
    getWeekNflGames(year, week),
  ]);

  const playersById = new Map(players.map(player => [player.id, player]));
  const gameByTeamId = new Map<string, (typeof games)[number]>();
  for (const game of games) {
    gameByTeamId.set(game.homeTeamId, game);
    gameByTeamId.set(game.awayTeamId, game);
  }

  const existingBySlot = new Map(
    savedWeek.entries.map(entry => [entry.position, entry]),
  );

  const writes: { slot: DfsSurvivorSlot; playerId: string; gameId: string }[] =
    [];
  const clears: DfsSurvivorSlot[] = [];

  for (const [slot, playerId] of slots) {
    const existing = existingBySlot.get(slot);
    const unchanged = existing?.playerId === playerId;
    if (unchanged) continue;

    // Whatever is being replaced or removed must not have started yet either,
    // otherwise a locked pick could be swapped out after kickoff.
    if (existing) {
      const existingGame = games.find(game => game.id === existing.nflGameId);
      if (existingGame && existingGame.gameStartTime <= now) {
        return {
          error: `${slot} is locked - that game has already started.`,
        };
      }
    }

    if (!playerId) {
      clears.push(slot);
      continue;
    }

    const player = playersById.get(playerId);
    if (!player?.currentNFLTeam) {
      return {
        error: `No current team on file for the player picked at ${slot}.`,
      };
    }

    // A page loaded before the picker hid the old OAK defense can still post it.
    if (!isCurrentDefenseOrNotDefense(player)) {
      return {
        error: `${player.fullName} is no longer a current defense. Pick ${player.currentNFLTeam.sleeperId} instead.`,
      };
    }

    if (!SLOT_POSITIONS[slot].includes(player.position ?? '')) {
      return {
        error: `${player.fullName} is a ${player.position} and can't fill ${slot}.`,
      };
    }

    const game = gameByTeamId.get(player.currentNFLTeam.id);
    if (!game) {
      return {
        error: `${player.fullName} is on a bye in week ${week}.`,
      };
    }
    if (game.gameStartTime <= now) {
      return {
        error: `${player.fullName}'s game has already started.`,
      };
    }

    writes.push({ slot, playerId, gameId: game.id });
  }

  if (writes.length === 0 && clears.length === 0) {
    return { message: 'No changes to save.' };
  }

  // A player may only be used once all season. Anything already banked in
  // another week has to be released first, which the UI asks about explicitly.
  const elsewhere = await getDfsSurvivorEntriesInOtherWeeks({
    userId,
    year,
    week,
    playerIds: writes.map(write => write.playerId),
  });

  const blocked = elsewhere.filter(entry => !released.has(entry.playerId));
  if (blocked.length > 0) {
    const first = blocked[0];
    return {
      error: `${first.player.fullName} is already used in week ${first.week}. Move them here to free up that slot.`,
    };
  }

  // A released player's other week must not have kicked off either.
  for (const entry of elsewhere) {
    const game = await getNflGameById(entry.nflGameId);
    if (game && game.gameStartTime <= now) {
      return {
        error: `${entry.player.fullName} can't be moved - their week ${entry.week} game has already started.`,
      };
    }
  }

  await updateDfsSurvivorLineup({
    userId,
    year,
    week,
    deleteEntryIds: elsewhere.map(entry => entry.id),
    clearSlots: clears,
    picks: writes,
  });

  const moved = elsewhere.length
    ? ` ${elsewhere.length} pick${
        elsewhere.length === 1 ? '' : 's'
      } moved from another week.`
    : '';

  return {
    message: `Week ${week} saved.${moved}`,
  };
}
