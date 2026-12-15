import { Fragment, type ReactNode } from 'react';

/** Mentions, bold text and escaped characters: what a writeup is made of. */
const TOKEN = /<@!?(\d+)>|\*\*(.+?)\*\*|\\([^\w\s])/;

/**
 * Text roughly as Discord shows it, with each mention as the member's name.
 * Any other markdown stays as typed.
 */
export default function DiscordText({
  text,
  names,
}: {
  text: string;
  /** Members' names by Discord ID. */
  names: Map<string, string>;
}) {
  const parts: ReactNode[] = [];
  let rest = text;
  for (let match = TOKEN.exec(rest); match; match = TOKEN.exec(rest)) {
    const [whole, mentionedId, bold, escaped] = match;
    parts.push(rest.slice(0, match.index));
    parts.push(
      mentionedId ? (
        <span className='bg-secondary px-1 font-semibold'>
          @{names.get(mentionedId) ?? 'unknown member'}
        </span>
      ) : bold ? (
        <strong>
          <DiscordText text={bold} names={names} />
        </strong>
      ) : (
        escaped
      ),
    );
    rest = rest.slice(match.index + whole.length);
  }
  parts.push(rest);

  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>{part}</Fragment>
      ))}
    </>
  );
}
