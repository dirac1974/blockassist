import { describe, expect, it } from 'vitest';
import { account } from './account';
import { common } from './common';
import { dictionary, translator, type Entries } from './dictionary';
import { driver } from './driver';
import { PAID_AFTER_DAYS } from '../features/payout';
import { clock, dayName, daysFrom, partOfDay } from './format';
import { problem } from './problem';
import { reviewer } from './reviewer';
import { rider } from './rider';
import { connected } from './connected';
import { town } from './town';

const areas = { common, rider, driver, problem, reviewer, account, town };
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

describe('the sentences for the test program on this computer', () => {
  const pairs = (['en', 'es'] as const).flatMap((lang) => Object.entries(connected[lang]).flatMap(([area, texts]) =>
    Object.entries(texts!).map(([key, text]) => ({ lang, key, text: text as string, instead: (areas[area as keyof typeof areas][lang] as Entries)[key] as string }))));
  it('take the place of a sentence there is, with the same placeholders, in both languages', () => {
    for (const { key, text, instead } of pairs) expect(placeholders(text), key).toEqual(placeholders(instead));
    expect(pairs.filter((p) => p.lang === 'en').map((p) => p.key)).toEqual(pairs.filter((p) => p.lang === 'es').map((p) => p.key));
  });
  it('claim nothing that is not so: not public, not secure, not independent', () => {
    const all = [...pairs, ...(['en', 'es'] as const).flatMap((lang) => Object.entries(town[lang]).map(([key, text]) => ({ lang, key, text })))];
    const never = { en: words('public', 'secure', 'independent', 'nobody can take', 'blockchain'), es: words('públic[oa]s?', 'segur[oa]s?', 'independientes?', 'nadie puede', 'blockchain') };
    expect(all.filter((l) => l.key !== 'money.now' && never[l.lang].test(l.text))).toEqual([]);
    expect(pairs.filter((l) => never[l.lang].test(l.text.replace(l.instead, '')))).toEqual([]);
    expect(all.filter((l) => NEVER[l.lang].test(l.text) || SAFE[l.lang].test(l.text) || NEVER_CLAIM[l.lang].test(l.text))).toEqual([]);
  });
});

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

describe('what the driver’s side says about a ride that is over', () => {
  const say = (dict: { en: Entries; es: Entries }, lang: 'en' | 'es', key: string) => dict[lang][key] as string;
  it('never has room for a name or a place', () => {
    const after = Object.entries(driver.en).filter(([key]) => /^(done|held|cancelled|earnings)\./.test(key));
    expect(after.length).toBeGreaterThan(40);
    for (const [key, text] of after) expect(placeholders(text as string).filter((p) => p === 'name' || p === 'place'), key).toEqual([]);
  });

  it('does not say why a fare is on hold to anybody but the one who reported: with two people in the car, that would name the other', () => {
    const neutral: [{ en: Entries; es: Entries }, string[]][] = [
      [problem, ['hold.title', 'hold.body']], [driver, ['held.stoppedTitle', 'held.stoppedBody', 'earnings.heldFare', 'earnings.heldWhy']],
      [rider, ['held.stopped', 'held.stoppedHelp', 'held.title', 'held.fare', 'held.fareOther', 'settled.safety', 'settled.safetyOther', 'status.hold', 'where.held', 'where.stopped', 'where.stoppedDetail']],
      [account, ['balance.onHold']], [{ en: connected.en.account!, es: connected.es.account! }, ['balance.onHold']],
    ];
    for (const lang of ['en', 'es'] as const) for (const [dict, keys] of neutral) for (const key of keys) {
      expect(say(dict, lang, key), key).toMatch(/\w/);
      expect(say(dict, lang, key), key).not.toMatch(/safe|segur|danger|peligro|report|inform|avis|problem|trained|capacitad/i);
    }
  });
});

describe('when the driver is paid', () => {
  it('is three days after the ride in every sentence that names no day, as the rules say', () => {
    const texts = (['en', 'es'] as const).flatMap((lang) => {
      const [a, d, r] = [translator(account, lang), translator(driver, lang), translator(rider, lang)];
      const count = PAID_AFTER_DAYS;
      return [a('help.how4Detail', { count }), a('help.drive4Detail', { count }), a('money.plan2Detail', { count }), d('practice.payout', { count }), r('settled.autoHelp', { count, name: 'Rosa', time: '' })];
    });
    for (const text of texts) expect(text).toMatch(/\b3 (real )?(days|días)\b/);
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
  it('starts a sentence with a capital, also when it starts with "your rider"', () => {
    const say = translator(dictionary({ a: '{name} paid. {name} left {name}. So {name}, {place}' }, { a: '{name} {place}' }), 'en');
    expect(say('a', { name: 'your rider', place: 'here' })).toBe('Your rider paid. Your rider left your rider. So your rider, here');
  });
});

describe('format', () => {
  it('counts calendar days, not 24-hour blocks', () => {
    const late = new Date(2026, 2, 7, 23, 30).getTime();
    expect(daysFrom(new Date(2026, 2, 8, 0, 10).getTime(), late)).toBe(1);
    expect(daysFrom(new Date(2026, 2, 9, 12).getTime(), late)).toBe(2); // across the change to daylight time
    expect(daysFrom(late, late)).toBe(0);
  });
  it('calls a day in the week ahead by its name, and gives any other its date', () => {
    const now = new Date(2026, 11, 24, 13, 31).getTime();
    const name = (days: number, lang: 'en' | 'es') => dayName(new Date(2026, 11, 24 + days, 9).getTime(), now, lang);
    expect([3, 6, 7, -3].map((days) => name(days, 'en'))).toEqual(['Sunday', 'Wednesday', 'Thursday, December 31', 'Monday, December 21']);
    expect([3, 7].map((days) => name(days, 'es'))).toEqual(['domingo', 'jueves, 31 de diciembre']);
    const [en, es] = [translator(driver, 'en'), translator(driver, 'es')];
    expect(en('done.later', { when: en('when.onDay', { day: name(3, 'en'), time: '1:31 PM' }) })).toBe('Yours on Sunday at 1:31 PM, or sooner if your rider says all is good.');
    expect(es('done.later', { when: es('when.onDay', { day: name(3, 'es'), time: 'la 1:31 p. m.' }) })).toBe('Es suyo el domingo a la 1:31 p. m., o antes si su pasajero dice que todo está bien.');
  });
  it('knows the part of the day, and no more', () => {
    const at = (hour: number) => new Date(2026, 0, 5, hour, 59).getTime();
    expect([4, 5, 11, 12, 16, 17, 20, 21].map((h) => partOfDay(at(h), 'en'))).toEqual(['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night']);
    expect(partOfDay(at(18), 'es')).toBe('por la noche');
  });
  it('writes the time without seconds', () => {
    expect(clock(new Date(2026, 0, 5, 14, 14).getTime(), 'en').replace(/\s/g, ' ')).toBe('2:14 PM');
  });
});
