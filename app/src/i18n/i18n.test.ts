import { describe, expect, it } from 'vitest';
import { account } from './account';
import { common } from './common';
import { dictionary, translator, type Entries } from './dictionary';
import { driver } from './driver';
import { clock, daysFrom } from './format';
import { problem } from './problem';
import { reviewer } from './reviewer';
import { rider } from './rider';

const areas = { common, rider, driver, problem, reviewer, account };
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const words = (...list: string[]) => new RegExp(`(?<![\\p{L}])(${list.join('|')})(?![\\p{L}])`, 'iu');

const NEVER = {
  en: words('usdc', 'tokens?', 'wallets?', 'escrow', 'blockchains?', 'gas', 'transactions?', 'signatures?', 'hash(es)?', 'smart contracts?', 'jur(or|y|ors)', 'mediators?', 'disputes?', 'bonds?', 'governance', 'devnet'),
  es: words('usdc', 'tokens?', 'fichas?', 'billeteras?', 'escrow', 'blockchain', 'cadenas? de bloques', 'gas', 'transacci(ón|ones)', 'hash', 'contratos? inteligentes?', 'jurados?', 'mediador(es|a)?', 'disputas?', 'fianzas?', 'gobernanza', 'devnet'),
};
const NEVER_CLAIM = {
  en: words('verified', 'background[- ]checked', 'guaranteed?', 'help is on the way', 'contacts were alerted'),
  es: words('verificad[oa]s?', 'garantizad[oa]s?', 'la ayuda va en camino', 'sus contactos fueron avisados'),
};
// "seguro" is also the word for insurance, so Spanish bans the claims, not the word.
const SAFE = { en: words('safe'), es: words('(viajes?|conductor(es|a)?|autos?) segur[oa]s?', 'es segur[oa]', 'está a salvo') };
const EMOJI = /\p{Extended_Pictographic}/u;
const BRITISH = words('neighbours?', 'licence', 'colour', 'dialler', 'kerb');

describe.each(Object.entries(areas) as [string, { en: Entries; es: Entries }][])('%s dictionary', (area, dict) => {
  it('has the same keys in both languages', () => {
    expect(Object.keys(dict.es).sort()).toEqual(Object.keys(dict.en).sort());
  });

  const lines = (['en', 'es'] as const).flatMap((lang) =>
    Object.entries(dict[lang]).flatMap(([key, entry]) => (typeof entry === 'string' ? [entry] : [entry.one, entry.other]).map((text) => ({ lang, key, text }))));

  it('keeps every placeholder in Spanish', () => {
    for (const [key, entry] of Object.entries(dict.en)) {
      const other = dict.es[key]!;
      expect(typeof other, key).toBe(typeof entry);
      const texts = (e: typeof entry) => (typeof e === 'string' ? [e] : [e.one, e.other]);
      texts(entry).forEach((text, i) => expect(placeholders(texts(other)[i]!), key).toEqual(placeholders(text)));
    }
  });

  it('leaves nothing empty', () => {
    expect(lines.filter((l) => l.text.trim() === '')).toEqual([]);
  });

  it('uses no word the spec bans', () => {
    const moneyPage = (key: string) => area === 'account' && key.startsWith('money.');
    expect(lines.filter((l) => !moneyPage(l.key) && NEVER[l.lang].test(l.text))).toEqual([]);
    expect(lines.filter((l) => NEVER_CLAIM[l.lang].test(l.text))).toEqual([]);
    // "I'm safe. Go back." is the person's own statement in the safety flow. Nowhere else.
    expect(lines.filter((l) => area !== 'problem' && SAFE[l.lang].test(l.text))).toEqual([]);
  });

  it('uses no emoji and American spelling', () => {
    expect(lines.filter((l) => EMOJI.test(l.text) || (l.lang === 'en' && BRITISH.test(l.text)))).toEqual([]);
  });
});

describe('translator', () => {
  const dict = dictionary(
    { hello: 'Hello {name}', cars: { one: '{count} car', other: '{count} cars' } },
    { hello: 'Hola {name}', cars: { one: '{count} auto', other: '{count} autos' } },
  );
  it('fills in names and picks the plural', () => {
    const [en, es] = [translator(dict, 'en'), translator(dict, 'es')];
    expect(en('hello', { name: 'Rosa' })).toBe('Hello Rosa');
    expect(en('cars', { count: 1 })).toBe('1 car');
    expect(es('cars', { count: 0 })).toBe('0 autos');
  });
});

describe('format', () => {
  it('counts calendar days, not 24-hour blocks', () => {
    const late = new Date(2026, 2, 7, 23, 30).getTime();
    expect(daysFrom(new Date(2026, 2, 8, 0, 10).getTime(), late)).toBe(1);
    expect(daysFrom(new Date(2026, 2, 9, 12).getTime(), late)).toBe(2); // across the change to daylight time
    expect(daysFrom(late, late)).toBe(0);
  });
  it('writes the time without seconds', () => {
    expect(clock(new Date(2026, 0, 5, 14, 14).getTime(), 'en').replace(/\s/g, ' ')).toBe('2:14 PM');
  });
});
