/** Discord rejects a message whose content is longer than this. */
export const DISCORD_MESSAGE_LIMIT = 2000;

/**
 * Splits text into messages Discord will accept, breaking between lines so a
 * list never has an entry cut in half. A single line longer than the limit
 * breaks between words, which also keeps mentions and emoji whole, and only a
 * word longer than the limit is hard-split. With `titled`, the first line is a
 * title, which is never left in a message without the text under it.
 */
export function splitDiscordMessage(
  text: string,
  limit = DISCORD_MESSAGE_LIMIT,
  { titled = false } = {},
): string[] {
  const messages: string[] = [];
  const lines = text.split('\n');
  let current = titled ? lines.shift() ?? '' : '';
  // The line under a title has to fit beside it.
  let room = titled ? limit - current.length - 1 : limit;

  for (const line of lines) {
    const pieces: string[] = [];
    let rest = line;
    while (rest.length > room) {
      const space = rest.lastIndexOf(' ', room);
      const end = space > 0 ? space : room;
      pieces.push(rest.slice(0, end));
      rest = rest.slice(space > 0 ? end + 1 : end);
      room = limit;
    }
    pieces.push(rest);
    room = limit;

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
