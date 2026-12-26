import { composeWriteup } from './compose.server';
import type {
  Breakdown,
  OverallRow,
  StandingsRow,
  SurvivorFigures,
  WeeklyFigures,
} from './figures';
import type { WriteupMember } from './text';
import { embedLength } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../bot/utils');
vi.mock('~/db.server', () => ({ prisma: {} }));

const id = (n: number) => `1000000000000000${String(n).padStart(2, '0')}`;

const row = (n: number, rank: number, score: number): StandingsRow => ({
  userId: `user-${n}`,
  discordId: id(n),
  name: `Member ${n}`,
  username: null,
  rank,
  score,
  label: `${score}`,
});

const overallRow = (n: number, rank: number, score: number): OverallRow => ({
  ...row(n, rank, score),
  previousRank: null,
});

const noBreakdown: Breakdown = { kind: 'teams', rows: [] };

const weekly = (overrides: Partial<WeeklyFigures> = {}): WeeklyFigures => ({
  game: 'QB_STREAMING',
  year: 2026,
  week: 14,
  notReady: null,
  results: [row(1, 1, 40), row(2, 2, 30)],
  overall: [overallRow(2, 1, 400), overallRow(1, 2, 390)],
  breakdown: noBreakdown,
  ...overrides,
});

const compose = (
  figures: WeeklyFigures | SurvivorFigures,
  { text = 'Hello', includeBreakdown = true } = {},
) => composeWriteup({ text, includeBreakdown, figures, emojis: [] });

const embedsOf = (figures: WeeklyFigures | SurvivorFigures) =>
  compose(figures)
    .messages.flatMap(message => message.embeds)
    .map(embed => ({
      title: embed.data.title,
      lines: embed.data.description?.split('\n') ?? [],
    }));

describe('standings embeds', () => {
  it('lists the week, then overall through the week', () => {
    expect(embedsOf(weekly())).toEqual([
      {
        title: 'QB Streaming: Week 14',
        lines: [`**1** <@${id(1)}> — 40`, `**2** <@${id(2)}> — 30`],
      },
      {
        title: 'QB Streaming: Overall Through Week 14',
        lines: [`**1** <@${id(2)}> — 400`, `**2** <@${id(1)}> — 390`],
      },
    ]);
  });

  it('takes everyone ranked fifth or better, ten rows at most', () => {
    const tied = [
      ...[1, 2, 3, 4].map(n => row(n, n, 100 - n)),
      ...Array.from({ length: 10 }, (_, i) => row(i + 5, 5, 50)),
      row(20, 15, 10),
    ];
    const [{ lines }] = embedsOf(weekly({ results: tied }));

    expect(lines).toHaveLength(11);
    expect(lines[9]).toBe(`**5** <@${id(10)}> — 50`);
    expect(lines[10]).toBe('+4 more tied');
  });

  it('counts a negative top score as a win outside Locks', () => {
    const figures = weekly({
      game: 'SPREAD_POOL',
      results: [row(1, 1, -5), row(2, 2, -20)],
    });

    expect(compose(figures, { text: '{winner}' }).messages[0].content).toBe(
      `**Week 14**\n<@${id(1)}>`,
    );
    expect(embedsOf(figures)[0].lines).toHaveLength(2);
  });

  it('leaves out the standings of a week with no scores yet', () => {
    const figures = weekly({
      notReady: 'Week 14 has not been scored yet.',
      results: [row(1, 1, 0), row(2, 1, 0)],
    });

    expect(embedsOf(figures).map(embed => embed.title)).toEqual([
      'QB Streaming: Overall Through Week 14',
    ]);
  });
});

describe('Locks', () => {
  const teams: Breakdown = {
    kind: 'teams',
    rows: [
      { key: 'a', team: 'Bears', pickers: 3, result: 'Won', tone: 'positive' },
      { key: 'b', team: 'Jets', pickers: 1, result: 'Lost', tone: 'negative' },
    ],
  };
  const allZero = weekly({
    game: 'LOCKS',
    results: [row(1, 1, 0), row(2, 1, 0)],
    overall: [overallRow(1, 1, 9), overallRow(2, 2, 0)],
    breakdown: teams,
  });

  it('never lists a score of 0, and drops the week when all are', () => {
    expect(embedsOf(allZero)).toEqual([
      {
        title: 'Locks Challenge: Overall Through Week 14',
        lines: [`**1** <@${id(1)}> — 9`],
      },
      {
        title: 'Locks Challenge: Teams Picked',
        lines: ['Bears — Won (3 picks)', 'Jets — Lost (1 pick)'],
      },
    ]);
  });

  it('has no winner to name when everyone scored 0', () => {
    expect(compose(allZero, { text: '{winner} {leader}' }).problems).toEqual([
      '{winner} has nobody to name: everyone scored 0 in week 14.',
    ]);
    expect(compose(allZero, { text: 'Rough week' }).problems).toEqual([]);
  });
});

describe('breakdown embeds', () => {
  const lastEmbed = (breakdown: Breakdown) =>
    embedsOf(weekly({ breakdown })).at(-1)?.lines;

  it('lists every QB picked, by list', () => {
    expect(
      lastEmbed({
        kind: 'quarterbacks',
        lists: [
          {
            title: 'Standard',
            rows: [{ key: 'a', name: 'Bo Nix', points: 21.5, pickers: 4 }],
          },
          {
            title: 'Deep',
            rows: [{ key: 'b', name: 'Joe Flacco', points: 8, pickers: 1 }],
          },
        ],
      }),
    ).toEqual([
      '**Standard**',
      'Bo Nix — 21.50 (4 picks)',
      '',
      '**Deep**',
      'Joe Flacco — 8.00 (1 pick)',
    ]);
  });

  it('lists every team bet on', () => {
    expect(
      lastEmbed({
        kind: 'bets',
        rows: [
          {
            key: 'a',
            team: 'Bears -3.5',
            amount: 120,
            bettors: 6,
            result: 'Covered',
            tone: 'positive',
          },
        ],
      }),
    ).toEqual(['Bears -3.5 — Covered, 120 bet by 6']);
  });

  it('lists the winning lineup', () => {
    expect(
      lastEmbed({
        kind: 'lineups',
        lineups: [
          {
            member: { discordId: id(1), name: 'Member 1' },
            label: '150.20',
            players: [{ slot: 'QB', name: 'Bo Nix', points: 21.5 }],
          },
        ],
      }),
    ).toEqual([`<@${id(1)}> — 150.20`, '**QB** Bo Nix — 21.50']);
  });

  it('can be left out', () => {
    const breakdown: Breakdown = {
      kind: 'bets',
      rows: [
        {
          key: 'a',
          team: 'Bears -3.5',
          amount: 1,
          bettors: 1,
          result: 'Lost',
          tone: null,
        },
      ],
    };
    const count = (includeBreakdown: boolean) =>
      compose(weekly({ breakdown }), { includeBreakdown }).messages[0].embeds
        .length;

    expect(count(true)).toBe(3);
    expect(count(false)).toBe(2);
  });
});

describe('Survivor embeds', () => {
  const member = (n: number): WriteupMember => ({
    discordId: id(n),
    name: `Member ${n}`,
  });
  const survivor = (
    overrides: Partial<SurvivorFigures['pools'][number]> = {},
  ): SurvivorFigures => ({
    game: 'SURVIVOR',
    year: 2026,
    week: 4,
    notReady: null,
    pools: [
      {
        id: 'pool',
        name: 'FlexSpot Survivor',
        summary: {
          week: 4,
          aliveBefore: 5,
          aliveAfter: 2,
          topPick: { team: 'KC', count: 3, result: 'LOSS' },
          topBust: { team: 'KC', count: 2 },
          missed: 1,
        },
        out: [
          { member: member(1), team: 'KC' },
          { member: { discordId: null, name: 'sleeper_guy' }, team: 'KC' },
          { member: member(3), team: null },
        ],
        left: [member(4), member(5)],
        winners: null,
        ...overrides,
      },
    ],
  });

  it('says who is alive, who went out on whom, and the top pick', () => {
    expect(embedsOf(survivor())).toEqual([
      {
        title: 'FlexSpot Survivor: Week 4',
        lines: [
          '**2** of 5 survived',
          'Most popular pick: **KC** (3 picks)',
          '',
          '**Went Out**',
          `KC: <@${id(1)}>, sleeper\\_guy`,
          `No pick: <@${id(3)}>`,
          '',
          '**Still Alive**',
          `<@${id(4)}>, <@${id(5)}>`,
        ],
      },
    ]);
  });

  it('does not name everyone left while the field is big', () => {
    const left = Array.from({ length: 11 }, (_, i) => member(i + 10));

    expect(embedsOf(survivor({ left }))[0].lines).not.toContain(
      '**Still Alive**',
    );
  });

  it('only names a winner in the week the pool is decided', () => {
    expect(compose(survivor(), { text: '{winner} {leader}' }).problems).toEqual(
      [
        '{winner} has nobody to name: no Survivor pool was decided in week 4.',
        '{leader} has nobody to name: Survivor has no overall leader.',
      ],
    );
    expect(
      compose(survivor({ winners: [member(4)] }), { text: '{winner}' })
        .messages[0].content,
    ).toBe(`**Week 4**\n<@${id(4)}>`);
  });
});

describe('messages', () => {
  it('starts the first message with the bold week, then the text', () => {
    const { messages } = compose(weekly(), { text: 'Hello' });

    expect(messages[0].content).toBe('**Week 14**\nHello');
  });

  it('puts the week on the first message of a split writeup only', () => {
    const { messages } = compose(weekly(), {
      text: Array.from({ length: 300 }, (_, i) => `Line number ${i}`).join(
        '\n',
      ),
    });

    expect(messages.length).toBeGreaterThan(1);
    expect(messages[0].content.startsWith('**Week 14**\n')).toBe(true);
    for (const { content } of messages.slice(1)) {
      expect(content).not.toContain('**Week');
    }
    for (const { content } of messages) {
      expect(content.length).toBeLessThanOrEqual(2000);
    }
  });

  it.each([
    ['fits a message, but not beside the week', 'word '.repeat(398).trim()],
    ['is longer than a message', 'word '.repeat(450).trim()],
  ])('keeps the week with a first paragraph that %s', (_, text) => {
    const { messages } = compose(weekly(), { text });

    expect(messages).toHaveLength(2);
    expect(messages[0].content.startsWith('**Week 14**\nword ')).toBe(true);
    for (const { content } of messages) {
      expect(content.length).toBeLessThanOrEqual(2000);
    }
  });

  it('adds no week to empty text', () => {
    const { messages } = compose(weekly(), { text: '   ' });

    expect(messages.some(({ content }) => content.includes('**Week'))).toBe(
      false,
    );
  });

  it('splits long text, with the embeds under the last of it', () => {
    const { messages } = compose(weekly(), {
      text: Array.from({ length: 300 }, (_, i) => `Line number ${i}`).join(
        '\n',
      ),
    });

    expect(messages.length).toBeGreaterThan(1);
    for (const { content } of messages) {
      expect(content.length).toBeLessThanOrEqual(2000);
    }
    expect(messages.map(message => message.embeds.length)).toEqual([
      ...messages.slice(1).map(() => 0),
      2,
    ]);
  });

  it('keeps every message inside Discord’s embed limits', () => {
    const { messages } = compose(
      weekly({
        breakdown: {
          kind: 'teams',
          rows: Array.from({ length: 400 }, (_, i) => ({
            key: `${i}`,
            team: `A team with a long name ${i}`,
            pickers: 1,
            result: 'Won',
            tone: null,
          })),
        },
      }),
    );

    expect(messages.length).toBeGreaterThan(1);
    for (const { embeds } of messages) {
      expect(embeds.length).toBeLessThanOrEqual(10);
      expect(
        embeds.reduce((sum, embed) => sum + embedLength(embed.data), 0),
      ).toBeLessThanOrEqual(6000);
    }
  });
});
