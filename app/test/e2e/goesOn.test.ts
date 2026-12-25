import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Person } from '../../e2e/lib/person.mjs';
import { wentOn } from '../../e2e/lib/town.mjs';
import { steps } from '../../../town/examples/panels.json';
import { goesOnFrom } from '../../src/adapters/town/genuine';
import { decodeRide } from '../../src/adapters/town/chain/accounts';
import { STORIES, account, story, tampered } from '../town/recorded';

// With the town a journey does a check again if the ride has gone on meanwhile. What the app has lost, or taken back, is not that.

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });

interface Look { entries?: object[]; cases?: object[] }

/** Reloads a page that says something else afterwards, while the phone keeps `before` and then `now`. The second reload changes nothing more. */
async function reload(before: Look, now: Look, texts = ['Your driver is 2 minutes away', 'Your driver is here']): Promise<'fails' | 'is done again'> {
  let reloads = 0;
  const person = Object.assign(Object.create((Person as { prototype: object }).prototype) as { reloadsTheSame(what: string): Promise<void> }, {
    run: { town: {}, step() {} }, still: async () => {}, path: () => '/ride', allText: async () => texts[Math.min(1, reloads)],
    page: {
      reload: async () => { reloads += 1; },
      evaluate: async (work: () => unknown) => {
        if (String(work).includes('requestAnimationFrame')) return vi.setSystemTime(Date.now() + 9000); // it waits eight seconds for the page
        const outside = globalThis as { localStorage?: unknown };
        outside.localStorage = { getItem: () => JSON.stringify(reloads === 0 ? before : now) };
        try { return work(); } finally { delete outside.localStorage; }
      },
    },
  });
  return person.reloadsTheSame('something').then(() => { expect(reloads).toBe(2); return 'is done again' as const; }, () => { expect(reloads).toBe(1); return 'fails' as const; });
}

const at = (name: (typeof STORIES)[number], after: string) => story(name).frames.find((f) => f.after === after)!.ride!.data;
const NEWS = { disputed: null, offers: [], settled: null };
const ride = (id: string, more: object = {}) => ({ id, side: 'rider', account: at('paid', 'book_ride'), panels: [], announced: NEWS, said: [], noDraw: null, ...more });
const OURS = { round: 0, account: steps.drawn.accounts[0]!.data, panels: [steps.drawn.accounts[1]!.data], announced: NEWS, noDraw: null, file: {}, ballot: null, left: false };
const one = (id: string, more: object = {}) => ({ ...OURS, id, ...more });
const later = { account: at('paid', 'accept_ride') };

describe('a page that says something else after a reload', () => {
  it.each<[string, Look, Look]>([
    ['nothing has changed on the phone', { entries: [ride('A')], cases: [] }, { entries: [ride('A')], cases: [] }],
    ['a ride is lost', { entries: [ride('A'), ride('B')], cases: [] }, { entries: [ride('A')], cases: [] }],
    ['a ride is lost while another one goes on', { entries: [ride('A'), ride('B')], cases: [] }, { entries: [ride('A', later)], cases: [] }],
    ['a ride is lost and another one comes', { entries: [ride('A')], cases: [] }, { entries: [ride('B'), ride('C')], cases: [] }],
    ['a case is lost', { entries: [ride('A')], cases: [one('K')] }, { entries: [ride('A', later)], cases: [] }],
    ['everything is lost', { entries: [ride('A')], cases: [one('K')] }, {}],
    ['a ride has gone back', { entries: [ride('A', later)] }, { entries: [ride('A')] }],
    ['a ride is emptied', { entries: [ride('A', later)] }, { entries: [ride('A', { account: null })] }],
    ['the neighbors of a ride are lost', { entries: [ride('A', { panels: OURS.panels })] }, { entries: [ride('A', later)] }],
    ['what was announced is lost', { entries: [ride('A', { announced: { ...NEWS, disputed: { by: 'rider' } } })] }, { entries: [ride('A', later)] }],
    ['how it was settled is lost', { entries: [ride('A', { announced: { ...NEWS, settled: { how: 'clock' } } })] }, { entries: [ride('A', later)] }],
    ['an offer is lost', { entries: [ride('A', { announced: { ...NEWS, offers: [{ by: 'rider' }] } })] }, { entries: [ride('A', later)] }],
    ['somebody’s words are lost', { entries: [ride('A', { said: [{ by: 'driver' }] })] }, { entries: [ride('A', later)] }],
    ['that nobody could be drawn is lost', { entries: [ride('A', { noDraw: 'nobody' })] }, { entries: [ride('A', later)] }],
    ['the ride is now the other side’s', { entries: [ride('A')] }, { entries: [ride('A', { ...later, side: 'driver' })] }],
    ['the person’s own answer is lost', { cases: [one('K', { ballot: { vote: 1 } })] }, { cases: [one('K'), one('L')] }],
    ['what a case is about is lost', { cases: [one('K')] }, { cases: [one('K', { file: null }), one('L')] }],
    ['a case that was passed on is back', { cases: [one('K', { left: true })] }, { cases: [one('K'), one('L')] }],
    ['a closed case is open again', { cases: [one('K', { closed: true })] }, { cases: [one('K'), one('L')] }],
  ])('is a fault if %s', async (_what, before, now) => expect(await reload(before, now)).toBe('fails'));

  it.each<[string, Look, Look]>([
    ['a driver has said yes', { entries: [ride('A'), ride('B')] }, { entries: [ride('A', later), ride('B')] }],
    ['a booking has arrived on the chain', { entries: [ride('A', { account: null })] }, { entries: [ride('A')] }],
    ['the driver has said something', { entries: [ride('A')] }, { entries: [ride('A', { said: [{ by: 'driver' }] })] }],
    ['somebody asks this person for help', { entries: [ride('A')] }, { entries: [ride('A')], cases: [one('K')] }],
    ['the person has passed a case on, and then answered', { cases: [one('K', { left: true })] }, { cases: [one('K', { ballot: { vote: 1 } })] }],
  ])('is looked at again if %s', async (_what, before, now) => expect(await reload(before, now)).toBe('is done again'));
});

describe('the journeys read the chain as the app does', () => {
  it('for every two moments of the recorded rides', () => {
    for (const name of STORIES) {
      const frames = story(name).frames.map((f) => f.ride).filter((r) => r !== null);
      for (const a of frames) for (const b of frames.filter((f) => f.data !== a.data)) {
        const on = wentOn({ entries: [ride('A', { account: a.data })] }, { entries: [ride('A', { account: b.data })] });
        expect(on, `${name}: ${frames.indexOf(a)} to ${frames.indexOf(b)}`).toBe(goesOnFrom(decodeRide(account(a)), decodeRide(account(b))));
      }
    }
  });

  // At 209 is the state. The times follow it, and at 268 is the driver's offer, with the highest one after it.
  it.each<[string, (typeof STORIES)[number], string, number, number[]]>([
    ['a paid ride that is cancelled', 'paid', 'confirm', 209, [8]],
    ['another time for the same step', 'paid', 'accept_ride', 218, [1]],
    ['an offer that is gone', 'agreed', 'make_offer', 268, [0, 1, 128, 132, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ])('and never takes this for going on: %s', (_what, name, after, place, bytes) => {
    const before = story(name).frames.find((f) => f.after === after)!.ride!;
    const now = tampered(account(before), place, Uint8Array.from(bytes));
    expect(goesOnFrom(decodeRide(account(before)), decodeRide(now))).toBe(false);
    expect(wentOn({ entries: [ride('A', { account: before.data })] }, { entries: [ride('A', { account: Buffer.from(now.data).toString('base64') })] })).toBe(false);
  });

  it('for every two moments of the recorded panels: only later ones go on', () => {
    for (const [round, names] of [[1, ['drawn', 'seated', 'sealed', 'failed']], [2, ['drawn_again', 'seated_again', 'sealed_again', 'opened']]] as const) {
      const moments = names.map((name) => steps[name].accounts[round]!.data);
      moments.forEach((a, i) => moments.forEach((b, j) => {
        if (a !== b) expect(wentOn({ cases: [one('K', { panels: [a] })] }, { cases: [one('K', { panels: [b] })] }), `round ${round}: ${names[i]} to ${names[j]}`).toBe(j > i);
      }));
    }
  });
});
