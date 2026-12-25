/** How many lines a text takes when words move to the next line whole. A word longer than a line is broken. */
export function linesFor(text: string, lettersPerLine: number): number {
  const room = Math.max(1, Math.floor(lettersPerLine));
  return text.split('\n').reduce((total, paragraph) => {
    let lines = 1;
    let used = 0;
    for (const word of paragraph.split(' ')) {
      const next = used === 0 ? word.length : used + 1 + word.length;
      if (next <= room) { used = next; continue; }
      if (used > 0) lines += 1;
      lines += Math.max(0, Math.ceil(word.length / room) - 1);
      used = word.length % room || Math.min(word.length, room);
    }
    return total + lines;
  }, 0);
}
