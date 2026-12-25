import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => ({ name: f.replaceAll('\\', '/'), text: readFileSync(join(SRC, f), 'utf8') }));
const tags = (text: string, name: string) => text.match(new RegExp(`<${name}\\b[\\s\\S]*?/>`, 'g')) ?? [];

describe('links and buttons', () => {
  it('every link made by hand has an address, or Enter does nothing on it', () => {
    const byHand = files.filter((f) => /role[=:]\s*\{?["']link["']/.test(f.text));
    expect(byHand.length).toBeGreaterThan(0);
    expect(byHand.filter((f) => !/\bhref\b/.test(f.text)).map((f) => f.name)).toEqual([]);
  });

  it('a row that opens a page says so with `to`, not with a router call', () => {
    const wrong = files.flatMap((f) => [...tags(f.text, 'ListRow'), ...tags(f.text, 'PlaceRow')].filter((tag) => /onPress=\{\(\) => router\./.test(tag)).map(() => f.name));
    expect(wrong).toEqual([]);
  });
});
