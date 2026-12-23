import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ZERO = 19; // its number in the standard list of glyph names

/** How many outlines the zero has: two when it is open, three when a slash cuts its middle in half. */
function outlinesOfZero(file: string) {
  const b = readFileSync(new URL(`../../assets/fonts/${file}`, import.meta.url));
  const table = (tag: string) => {
    for (let at = 12; at < 12 + b.readUInt16BE(4) * 16; at += 16) if (b.toString('latin1', at, at + 4) === tag) return b.readUInt32BE(at + 8);
    throw new Error(`no ${tag}`);
  };
  const names = table('post') + 34;
  let glyph = 0;
  while (b.readUInt16BE(names + glyph * 2) !== ZERO) glyph += 1;
  const start = b.readInt16BE(table('head') + 50) === 1 ? b.readUInt32BE(table('loca') + glyph * 4) : b.readUInt16BE(table('loca') + glyph * 2) * 2;
  return b.readInt16BE(table('glyf') + start);
}

describe('the body font', () => {
  it.each(['400Regular', '700Bold', '800ExtraBold'])('has a plain zero in %s, so no amount looks crossed out', (weight) => {
    expect(outlinesOfZero(`AtkinsonPlainZero_${weight}.ttf`)).toBe(2);
  });
});
