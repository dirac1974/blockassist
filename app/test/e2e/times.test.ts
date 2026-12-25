import { describe, expect, it } from 'vitest';
import { sameToTheMinute as same } from '../../e2e/lib/person.mjs';

describe('two looks at one page of a journey', () => {
  it.each([
    ['nothing', '7 minutes to Rosa | by 10:15 AM | $9.50', '7 minutes to Rosa | by 10:15 AM | $9.50'],
    ['a minute of a clock', 'by 12:59 PM', 'by 1:00 PM'],
    ['a minute of a countdown', '2 minutes to Rosa | by 10:15 AM', '1 minute to Rosa | by 10:15 AM'],
    ['a minute of a countdown in Spanish', 'Faltan 2 minutos', 'Falta 1 minuto'],
  ])('are the same if this is apart: %s', (_what, a, b) => {
    expect([same(a, b), same(b, a)]).toEqual([true, true]);
  });

  it.each([
    ['two minutes', 'by 10:15 AM', 'by 10:17 AM'],
    ['a time that is gone', 'by 10:15 AM | 61 rides', 'by  AM | 61 rides'],
    ['a line that was only a time', 'A | 10:15 | B', 'A |  | B'],
    ['one of two times', '10:15 to 10:30', '10:15 to '],
    ['a time that has moved to another line', '10:15 | ', ' | 10:15'],
    ['the name in a countdown', '7 minutes to Rosa', '7 minutes to Omar'],
    ['an amount', '7 minutes to Rosa | $9.50', '7 minutes to Rosa | $9.51'],
    ['minutes that do not count down', 'Pickup: 8 minutes, 2 miles', 'Pickup: 7 minutes, 2 miles'],
  ])('are not the same if this is apart: %s', (_what, a, b) => {
    expect([same(a, b), same(b, a)]).toEqual([false, false]);
  });
});
