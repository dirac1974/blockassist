import { describe, expect, it } from 'vitest';
import { CAST_DRIVERS, CAST_RIDERS } from '../../src/adapters/sim/cast';
import { STORIES } from '../../src/adapters/sim/cases.data';
import { answerWords, complaintWords } from '../../src/adapters/sim/words';

const KINDS = ['wrong_charge', 'wrong_place', 'wrong_route', 'very_late', 'no_show', 'car_condition', 'behaviour', 'damage_or_mess', 'lost_item'] as const;
const all = (lang: 'en' | 'es') => [
  ...STORIES.flatMap((s) => [s.rider?.[lang], s.driver?.[lang]]).filter((t): t is string => !!t),
  ...KINDS.flatMap((k) => (['rider', 'driver'] as const).flatMap((by) => [null, 'ended_short', 'very_late'].map((rule) => answerWords(by, k, rule, lang)))),
  complaintWords('ended_short', lang), complaintWords('very_late', lang),
];
// The same limits as for the screens (docs/rides/SPEC.md, "Never").
const NEVER = {
  en: /\b(usdc|tokens?|wallets?|escrow|blockchain|gas|transactions?|signatures?|hash|jurors?|mediators?|disputes?|bonds?|governance|verified|guaranteed|safe|neighbours?)\b/i,
  es: /\b(usdc|tokens?|billeteras?|blockchain|gas|jurados?|disputas?|fianzas?|gobernanza|verificad[oa]|garantizad[oa])\b/i,
};

describe('what simulated people say', () => {
  for (const lang of ['en', 'es'] as const) {
    it(`keeps to the rules for words (${lang})`, () => {
      const names = [...CAST_DRIVERS, ...CAST_RIDERS].map((p) => p.firstName);
      for (const text of all(lang)) {
        expect(text).not.toMatch(NEVER[lang]);
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(text).toMatch(/^[A-ZÁÉÍÓÚÑ¿¡].*[.!?]$/);
        for (const name of names) expect(text).not.toMatch(new RegExp(`\\b${name}\\b`));
        for (const sentence of text.split(/[.!?]/)) expect(sentence.trim().split(/\s+/).length).toBeLessThanOrEqual(30);
      }
    });
  }

  it('gives each side of a case about the same space', () => {
    for (const { rider, driver } of STORIES) {
      if (rider && driver) expect(Math.max(rider.en.length, driver.en.length) / Math.min(rider.en.length, driver.en.length)).toBeLessThan(1.5);
    }
  });

  it('only admits to what happened', () => {
    expect(answerWords('driver', 'very_late', null, 'en')).not.toContain('traffic');
    expect(answerWords('driver', 'very_late', 'very_late', 'en')).toContain('traffic');
  });

  it('has plates that cannot be real', () => {
    for (const d of CAST_DRIVERS) expect(d.car.plate).toMatch(/^DEMO \d\d$/);
    expect(new Set(CAST_DRIVERS.map((d) => d.car.plate)).size).toBe(CAST_DRIVERS.length);
    expect(CAST_DRIVERS.length).toBeGreaterThanOrEqual(6);
  });
});
