/** Discord rejects a message whose content is longer than this. */
export const DISCORD_MESSAGE_LIMIT = 2000;

/**
 * Splits text into messages Discord will accept, breaking between lines so a
 * list never has an entry cut in half. A single line longer than the limit
 * breaks between words, which also keeps mentions and emoji whole, and only a
 * word longer than the limit is hard-split.
 */
export function splitDiscordMessage(
  text: string,
  limit = DISCORD_MESSAGE_LIMIT,
): string[] {
  const messages: string[] = [];
  let current = '';

  for (const line of text.split('\n')) {
    const pieces: string[] = [];
    let rest = line;
    while (rest.length > limit) {
      const space = rest.lastIndexOf(' ', limit);
      const end = space > 0 ? space : limit;
      pieces.push(rest.slice(0, end));
      rest = rest.slice(space > 0 ? end + 1 : end);
    }
    pieces.push(rest);

    for (const piece of pieces) {
      const next = current ? `${current}\n${piece}` : piece;
      if (next.length <= limit) {
        current = next;
      } else {
        messages.push(current);
        current = piece;
      }
    }
  }

  if (current.trim()) messages.push(current);
  return messages.map(message => message.trim()).filter(Boolean);
}
