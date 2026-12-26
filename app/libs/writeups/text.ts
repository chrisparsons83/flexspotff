/**
 * What an admin can type in a writeup beyond Discord's own markdown: the
 * {winner} and {leader} placeholders, member mentions and custom emoji. Kept
 * free of Discord and the database so the editor's preview can use it too.
 */

/** Someone a writeup names. `discordId` is null for an entry with no member. */
export type WriteupMember = { discordId: string | null; name: string };

export const PLACEHOLDERS = ['winner', 'leader'] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const PLACEHOLDER_LABELS: Record<Placeholder, string> = {
  winner: 'This Week’s Winner',
  leader: 'Overall Leader',
};

/** Who each placeholder names. One that is missing has not been settled. */
export type NamedMembers = Partial<Record<Placeholder, WriteupMember[]>>;

/** Above this many tied, a placeholder names them without pinging them. */
export const MAX_PLACEHOLDER_PINGS = 5;

const placeholderPattern = (placeholder: Placeholder) =>
  new RegExp(`\\{${placeholder}\\}`, 'gi');

export const usesPlaceholder = (text: string, placeholder: Placeholder) =>
  placeholderPattern(placeholder).test(text);

/**
 * A real Discord ID. A member made from an old spreadsheet has a stand-in,
 * which Discord would reject.
 */
export const isDiscordId = (id: string | null): id is string =>
  id !== null && /^\d{17,20}$/.test(id);

const escapeMarkdown = (name: string) =>
  name.replace(/[\\*_~`|<>#[\]]/g, '\\$&');

/** A member as Discord shows them: a mention chip, else their name. */
export const mention = ({ discordId, name }: WriteupMember) =>
  isDiscordId(discordId) ? `<@${discordId}>` : escapeMarkdown(name);

/** "A", "A and B", "A, B and C". */
export const joinNames = (names: string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : names.join('');

/**
 * Puts the week in bold above a writeup's text, as its first line. Empty text
 * gets no week, so there is nothing to post but the standings.
 */
export const withWeekTitle = (text: string, week: number) =>
  text.trim() ? `**Week ${week}**\n${text.trimStart()}` : text;

/** Writes each settled placeholder's members in, leaving the rest as typed. */
export function fillPlaceholders(text: string, named: NamedMembers) {
  return PLACEHOLDERS.reduce((filled, placeholder) => {
    const members = named[placeholder];
    if (!members) return filled;
    const names = joinNames(members.map(mention));
    return filled.replace(placeholderPattern(placeholder), () => names);
  }, text);
}

/** Every member mentioned in some text, by Discord ID, each listed once. */
export const mentionedIds = (text: string) => [
  ...new Set([...text.matchAll(/<@!?(\d{17,20})>/g)].map(match => match[1])),
];

/**
 * Everyone a writeup may ping: whoever the text mentions itself, and whoever
 * its placeholders name, unless too many are tied.
 */
export function pingableIds(text: string, named: NamedMembers) {
  const fromPlaceholders = PLACEHOLDERS.flatMap(placeholder => {
    const members = usesPlaceholder(text, placeholder)
      ? named[placeholder] ?? []
      : [];
    return members.length > MAX_PLACEHOLDER_PINGS
      ? []
      : members.map(member => member.discordId).filter(isDiscordId);
  });
  return new Set([...mentionedIds(text), ...fromPlaceholders]);
}

/** Tells an admin about to post a writeup who that will ping. */
export function pingSummary(
  text: string,
  named: NamedMembers,
  {
    names,
    alreadyPinged,
    isPartlyPosted,
  }: {
    /** Members' names by Discord ID. */
    names: Map<string, string>;
    /** Who the messages already sent have pinged, by Discord ID. */
    alreadyPinged: string[];
    isPartlyPosted: boolean;
  },
) {
  const pinged = [...pingableIds(text, named)]
    .filter(id => !alreadyPinged.includes(id))
    .map(id => names.get(id) ?? 'an unknown member');
  if (pinged.length === 0) return 'It pings nobody.';
  // The messages already sent are only edited, and an edit never pings.
  return isPartlyPosted
    ? `It pings ${joinNames(
        pinged,
      )}, but only if mentioned in the part still to be sent.`
    : `It pings ${joinNames(pinged)}.`;
}

/** Whether the text has anything that could be a custom emoji. */
export const mayHaveEmoji = (text: string) => /:\w+:/.test(text);

/**
 * Turns `:name:` into the server's custom emoji of that name. A name the
 * server does not have, such as one of Discord's own, stays as typed, and so
 * does an emoji already pasted in full.
 */
export function convertEmoji(
  text: string,
  emojis: { id: string; name: string; animated: boolean }[],
) {
  if (emojis.length === 0) return text;
  const byName = new Map(emojis.map(emoji => [emoji.name, emoji]));
  const names = [...byName.keys()].join('|');
  return text.replace(
    new RegExp(`<a?:\\w+:\\d+>|:(${names}):`, 'g'),
    (typed, name?: string) => {
      const emoji = name && byName.get(name);
      return emoji
        ? `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`
        : typed;
    },
  );
}

/** Who a placeholder names this week, or why it has nobody to name. */
export type PlaceholderState =
  | { members: WriteupMember[] }
  | { reason: string };

/**
 * How some text uses the placeholders: whom they name, why any it uses can't be
 * filled in, and which ones it could have used and did not. Null is a
 * placeholder the game does not have.
 */
export function placeholderUse(
  text: string,
  states: Record<Placeholder, PlaceholderState | null>,
) {
  const named: NamedMembers = {};
  const problems: string[] = [];
  const unused: string[] = [];
  for (const placeholder of PLACEHOLDERS) {
    const state = states[placeholder];
    const used = usesPlaceholder(text, placeholder);
    if (state && 'members' in state) {
      named[placeholder] = state.members;
      if (!used) unused.push(`{${placeholder}}`);
    } else if (used) {
      problems.push(
        state?.reason ?? `{${placeholder}} is not used for this game.`,
      );
    }
  }
  return { named, problems, unused };
}
