import type {
  Breakdown,
  StandingsRow,
  SurvivorPoolFigures,
  WriteupFigures,
} from './figures';
import { countingRows } from './figures';
import { WRITEUP_GAMES } from './games';
import { mention } from './text';
import { EmbedBuilder } from 'discord.js';

/** The standings embeds list everyone ranked this or better. */
const TOP_RANK = 5;
/** The most rows a tie can stretch an embed to. */
const MAX_ROWS = 10;
/** At this many left or fewer, a Survivor embed names them. */
const SMALL_FIELD = 10;
/** Well short of the 4096 characters Discord allows a description. */
const MAX_DESCRIPTION_LENGTH = 3800;
/** Keeps a line of names from outgrowing a description on its own. */
const NAMES_PER_LINE = 20;

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * One embed, or several when the lines would overflow a description. A line is
 * never cut in half.
 */
function linesEmbed(title: string, color: number, lines: string[]) {
  const descriptions: string[] = [];
  for (const line of lines) {
    const last = descriptions.length - 1;
    const joined = last >= 0 ? `${descriptions[last]}\n${line}` : line;
    if (last >= 0 && joined.length <= MAX_DESCRIPTION_LENGTH) {
      descriptions[last] = joined;
    } else {
      descriptions.push(line);
    }
  }
  return descriptions.map((description, index) =>
    new EmbedBuilder()
      .setTitle(index === 0 ? title : `${title} (cont.)`)
      .setColor(color)
      .setDescription(description),
  );
}

/** Everyone ranked fifth or better, ten rows at most. */
function standingsLines(rows: StandingsRow[]) {
  const top = rows.filter(row => row.rank <= TOP_RANK);
  // A dot after the rank would make a Discord list, which renumbers ties.
  const lines = top
    .slice(0, MAX_ROWS)
    .map(row => `**${row.rank}** ${mention(row)} — ${row.label}`);
  if (top.length > MAX_ROWS) {
    lines.push(`+${top.length - MAX_ROWS} more tied`);
  }
  return lines;
}

function breakdownLines(breakdown: Breakdown): string[] {
  switch (breakdown.kind) {
    case 'quarterbacks':
      return breakdown.lists
        .filter(list => list.rows.length > 0)
        .flatMap((list, index) => [
          `${index > 0 ? '\n' : ''}**${list.title}**`,
          ...list.rows.map(
            row =>
              `${row.name} — ${row.points.toFixed(2)} (${plural(
                row.pickers,
                'pick',
              )})`,
          ),
        ]);
    case 'bets':
      return breakdown.rows.map(
        row =>
          `${row.team} — ${row.result}, ${row.amount} bet by ${row.bettors}`,
      );
    case 'teams':
      return breakdown.rows.map(
        row => `${row.team} — ${row.result} (${plural(row.pickers, 'pick')})`,
      );
    case 'lineups': {
      const shown = breakdown.lineups.slice(0, TOP_RANK);
      const more = breakdown.lineups.length - shown.length;
      return [
        ...shown.flatMap((lineup, index) => [
          `${index > 0 ? '\n' : ''}${mention(lineup.member)} — ${lineup.label}`,
          ...lineup.players.map(
            player =>
              `**${player.slot}** ${player.name} — ${player.points.toFixed(2)}`,
          ),
        ]),
        ...(more > 0 ? [`+${more} more tied`] : []),
      ];
    }
  }
}

const BREAKDOWN_TITLES: Record<Breakdown['kind'], string> = {
  quarterbacks: 'QBs Picked',
  bets: 'Teams Bet On',
  teams: 'Teams Picked',
  lineups: 'Winning Lineup',
};

function poolLines(pool: SurvivorPoolFigures): string[] {
  const { summary } = pool;
  if (!summary) return [];

  const lines = [
    `**${summary.aliveAfter}** of ${summary.aliveBefore} survived`,
  ];
  if (summary.topPick) {
    const { team, count } = summary.topPick;
    lines.push(`Most popular pick: **${team}** (${plural(count, 'pick')})`);
  }

  if (pool.out.length > 0) {
    lines.push('\n**Went Out**');
    const byTeam = new Map<string | null, string[]>();
    for (const { member, team } of pool.out) {
      byTeam.set(team, [...(byTeam.get(team) ?? []), mention(member)]);
    }
    const teams = [...byTeam].sort(([, a], [, b]) => b.length - a.length);
    for (const [team, names] of teams) {
      for (let start = 0; start < names.length; start += NAMES_PER_LINE) {
        const some = names.slice(start, start + NAMES_PER_LINE).join(', ');
        lines.push(`${team ?? 'No pick'}: ${some}`);
      }
    }
  }

  if (pool.left.length > 0 && pool.left.length <= SMALL_FIELD) {
    lines.push('\n**Still Alive**', pool.left.map(mention).join(', '));
  }
  return lines;
}

/**
 * The embeds that go under a writeup. Mentions inside an embed show as name
 * chips and never notify. One with nothing to say is left out.
 */
export function buildWriteupEmbeds(
  figures: WriteupFigures,
  { includeBreakdown }: { includeBreakdown: boolean },
): EmbedBuilder[] {
  const { label, color } = WRITEUP_GAMES[figures.game];
  const { week } = figures;

  if (figures.game === 'SURVIVOR') {
    return figures.pools.flatMap(pool =>
      linesEmbed(`${pool.name}: Week ${week}`, color, poolLines(pool)),
    );
  }

  return [
    ...linesEmbed(
      `${label}: Week ${week}`,
      color,
      standingsLines(countingRows(figures, figures.results)),
    ),
    ...linesEmbed(
      `${label}: Overall Through Week ${week}`,
      color,
      standingsLines(countingRows(figures, figures.overall)),
    ),
    ...(includeBreakdown
      ? linesEmbed(
          `${label}: ${BREAKDOWN_TITLES[figures.breakdown.kind]}`,
          color,
          breakdownLines(figures.breakdown),
        )
      : []),
  ];
}
