// Which words may be on a screen. The app's own dictionaries tell English and Spanish apart.
import { registerHooks } from 'node:module';

registerHooks({ // the app's TypeScript files import each other without an extension
  resolve(name, context, next) {
    const found = context.parentURL?.endsWith('.ts') && name.startsWith('.') ? next(`${name}.ts`, context) : next(name, context);
    return found.url.endsWith('.ts') ? { ...found, format: 'module-typescript' } : found;
  },
});
const load = (file) => import(new URL(`../../src/${file}`, import.meta.url));
const books = await Promise.all(['common', 'rider', 'account', 'problem', 'reviewer', 'driver'].map(async (area) => (await load(`i18n/${area}.ts`))[area]));
const { FAMILIAR_PLACES, LANDMARKS } = await load('adapters/geo/places.data.ts');

/** Names and addresses of places are the same in every language. Longest first, so a name inside another one is not cut out of it. */
export const places = [...FAMILIAR_PLACES.flatMap((p) => [p.name, p.detail]), ...LANDMARKS.map((p) => p.name), 'Oakey Blvd', 'Decatur Blvd'].sort((a, b) => b.length - a.length);

export const familiar = (name) => FAMILIAR_PLACES.find((p) => p.name === name);

const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const placeWords = [...places, 'Practice home', 'Pancakes'].map(plain); // the last one is a name a journey gives to a place

/** What an address must not tell whoever sees the browser's history: a phone number, a spot on the map or a place. */
export function privateIn(url) {
  const { pathname, search, hash } = new URL(url);
  const said = decodeURIComponent((pathname + search + hash).replaceAll('+', ' '));
  if (/\d{3}\D{0,3}\d{3}\D?\d{4}/.test(said)) return 'a phone number';
  if (/-?\d{1,3}\.\d{3,}/.test(said)) return 'coordinates';
  const place = placeWords.find((name) => ` ${plain(said)} `.includes(` ${name} `));
  return place ? `the place "${place}"` : null;
}

// docs/rides/SPEC.md, "Never". The page about money is the one exception.
const NEVER_SHOW = ['usdc', 'tokens?', 'wallets?', 'escrow', 'blockchains?', 'gas', 'transactions?', 'signatures?', 'hash(es)?', 'smart contracts?', 'jurors?', 'mediators?', 'disputes?', 'bonds?', 'governance', 'devnet',
  'billeteras?', 'cadena de bloques', 'transacci[oó]n(es)?', 'firma digital', 'contratos? inteligentes?', 'jurados?', 'mediador(es)?', 'disputas?', 'gobernanza'];
const NEVER_CLAIM = ['verified', 'background[- ]checked', 'safe', 'guaranteed', 'help is on the way', 'contacts were alerted',
  'verificad[oa]s?', 'garantizad[oa]s?', 'la ayuda va en camino'];
const whole = (words) => new RegExp(`(?<![\\p{L}\\p{N}])(${words.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const BANNED = [whole(NEVER_SHOW), whole(NEVER_CLAIM)];
const ALLOWED = [/^I[’']m safe\. Go back\.$/]; // the exact words the spec gives this button
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;

export function bannedWords(said, { money = false } = {}) {
  const wrong = [];
  for (const text of said) {
    if (ALLOWED.some((ok) => ok.test(text))) continue;
    for (const banned of money ? BANNED.slice(1) : BANNED) {
      const hit = text.match(banned);
      if (hit) wrong.push(`banned word "${hit[0]}" in "${text.slice(0, 90)}"`);
    }
    if (EMOJI.test(text)) wrong.push(`emoji in "${text.slice(0, 60)}"`);
    if (/\{\w+\}|\bundefined\b|\bNaN\b|\[object /.test(text)) wrong.push(`unfinished sentence "${text.slice(0, 90)}"`);
  }
  return wrong;
}

const formsOf = (entry) => (typeof entry === 'string' ? [entry] : [entry.one, entry.other]);
const letters = (text) => text.replace(/\{\w+\}/g, '').replace(/[^\p{L}]/gu, '');
const spanish = new Set(books.flatMap((b) => Object.values(b.es).flatMap(formsOf)));
const english = books.flatMap((b) => Object.values(b.en).flatMap(formsOf)).filter((text) => !spanish.has(text) && letters(text).length > 1)
  .map((text) => ({ text, pattern: new RegExp(`^${text.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`, 'u') }));
const ENGLISH_WORD = /(?<![\p{L}])(the|you|your|yours|and|with|from|this|that|what|when|where|ride|rides|driver|rider|neighbors?|is|are|was|will|not|of|to|for|it|minutes?|miles?|today|tomorrow|yesterday|back|home|map|street|white|black|blue|silver|gray|red|green)(?![\p{L}])/iu;

/** An account number in groups of four. Its letters are chance, and sometimes they spell "oF". */
const ACCOUNT_NUMBER = /^(?:[1-9A-HJ-NP-Za-km-z]{4} ){7,10}[1-9A-HJ-NP-Za-km-z]{1,4}$/;

/** What is still English on a Spanish screen. `names`: people and other words that stay as they are. */
export function englishLeftovers(said, names = []) {
  const keep = [...places, ...names, 'English', 'BlockAssist', 'OpenStreetMap', 'OpenMapTiles', 'OpenFreeMap'];
  return said.flatMap((text) => {
    if (/^English$|^Continue in English$/.test(text) || ACCOUNT_NUMBER.test(text)) return [];
    const same = english.find((e) => e.pattern.test(text));
    const rest = keep.reduce((left, name) => left.replaceAll(name, ' '), text);
    if (!letters(rest)) return [];
    if (same) return [`English on a Spanish screen: "${text.slice(0, 90)}"`];
    const word = rest.match(ENGLISH_WORD);
    return word ? [`English word "${word[0]}" on a Spanish screen: "${text.slice(0, 90)}"`] : [];
  });
}
