import {
  convertEmoji,
  fillPlaceholders,
  mentionedIds,
  pingableIds,
  pingSummary,
  placeholderUse,
  usesPlaceholder,
  withWeekTitle,
} from './text';
import { describe, expect, it } from 'vitest';

const ANN = { discordId: '100000000000000001', name: 'Ann' };
const BOB = { discordId: '100000000000000002', name: 'Bob' };
const CAT = { discordId: '100000000000000003', name: 'Cat' };
/** Made from an old spreadsheet, so there is no account to mention. */
const OLD = { discordId: 'sheet-old_timer', name: 'old_timer' };

describe('week title', () => {
  it('puts a bold week on its own line above the text', () => {
    expect(withWeekTitle('What a week', 14)).toBe('**Week 14**\nWhat a week');
  });

  it('leaves no blank line under the week', () => {
    expect(withWeekTitle('\n  \r\nWhat a week', 14)).toBe(
      '**Week 14**\nWhat a week',
    );
  });

  it('adds nothing to empty or whitespace-only text', () => {
    expect(withWeekTitle('', 14)).toBe('');
    expect(withWeekTitle('  \n ', 14)).toBe('  \n ');
  });
});

describe('placeholders', () => {
  it('names everyone tied, and leaves an unsettled one as typed', () => {
    expect(
      fillPlaceholders('Well played {winner}! {leader} leads.', {
        winner: [ANN, BOB, CAT],
      }),
    ).toBe(
      'Well played <@100000000000000001>, <@100000000000000002> and <@100000000000000003>! {leader} leads.',
    );
  });

  it('writes a member with no Discord account as plain text', () => {
    expect(fillPlaceholders('{winner}', { winner: [OLD] })).toBe('old\\_timer');
    expect(pingableIds('{winner}', { winner: [OLD] }).size).toBe(0);
  });

  it('is found however it is capitalised', () => {
    expect(usesPlaceholder('Go {Winner}', 'winner')).toBe(true);
    expect(usesPlaceholder('Go winner', 'winner')).toBe(false);
  });
});

describe('pings', () => {
  it('tells the admin who a post will ping', () => {
    const names = new Map([ANN, BOB].map(row => [row.discordId, row.name]));
    const text = `{winner} beat <@${BOB.discordId}>`;
    const summary = (alreadyPinged: string[], isPartlyPosted: boolean) =>
      pingSummary(
        text,
        { winner: [ANN] },
        { names, alreadyPinged, isPartlyPosted },
      );

    expect(summary([], false)).toBe('It pings Bob and Ann.');
    // A retry never pings the same member again.
    expect(summary([ANN.discordId], true)).toBe(
      'It pings Bob, but only if mentioned in the part still to be sent.',
    );
    expect(summary([ANN.discordId, BOB.discordId], true)).toBe(
      'It pings nobody.',
    );
  });

  it('covers members in the text and behind placeholders, each once', () => {
    const text = `<@${ANN.discordId}> beat <@${ANN.discordId}> and {winner}`;

    expect([...pingableIds(text, { winner: [ANN, BOB] })]).toEqual([
      ANN.discordId,
      BOB.discordId,
    ]);
  });

  it('ignores a placeholder the text does not use', () => {
    expect(pingableIds('Nice week', { winner: [ANN] }).size).toBe(0);
  });

  it('names six or more tied without pinging them', () => {
    const tied = Array.from({ length: 6 }, (_, i) => ({
      discordId: `20000000000000000${i}`,
      name: `Tied ${i}`,
    }));

    expect(pingableIds('{winner}', { winner: tied }).size).toBe(0);
    expect(pingableIds('{winner}', { winner: tied.slice(1) }).size).toBe(5);
    // One of them mentioned by hand is still pinged.
    expect([
      ...pingableIds(`{winner} <@${tied[2].discordId}>`, { winner: tied }),
    ]).toEqual([tied[2].discordId]);
  });

  it('does not read a role or everyone as a member', () => {
    expect(mentionedIds('@everyone @here <@&100000000000000009>')).toEqual([]);
  });
});

describe('convertEmoji', () => {
  const emojis = [
    { id: '1', name: 'touchdown', animated: false },
    { id: '2', name: 'party', animated: true },
  ];

  it('converts the server’s emoji, animated ones included', () => {
    expect(convertEmoji(':touchdown::party:', emojis)).toBe(
      '<:touchdown:1><a:party:2>',
    );
  });

  it('leaves names the server does not have, and times, as typed', () => {
    expect(convertEmoji(':fire: at 10:30:15', emojis)).toBe(
      ':fire: at 10:30:15',
    );
    expect(convertEmoji(':fire:touchdown:', emojis)).toBe(
      ':fire<:touchdown:1>',
    );
  });

  it('leaves an emoji already pasted in full alone', () => {
    expect(convertEmoji('<a:party:99>', emojis)).toBe('<a:party:99>');
  });
});

describe('placeholderUse', () => {
  const states = {
    winner: { members: [ANN] },
    leader: { reason: '{leader} has nobody to name.' },
  };

  it('says which placeholders were there to use and were not', () => {
    // Nobody leads, so there is no {leader} to have used.
    expect(placeholderUse('Nice week', states)).toEqual({
      named: { winner: [ANN] },
      problems: [],
      unused: ['{winner}'],
    });
  });

  it('says why one in the text cannot be filled in', () => {
    expect(placeholderUse('{winner} {leader}', states)).toMatchObject({
      problems: ['{leader} has nobody to name.'],
      unused: [],
    });
    expect(
      placeholderUse('{leader}', { ...states, leader: null }).problems,
    ).toEqual(['{leader} is not used for this game.']);
  });
});
