import { describe, expect, it } from 'vitest';
import type { SimServices } from '../../src/adapters/sim';
import { HOUR, MINUTE, SECOND, book, onboarded, open, pass, rideTo, savedWorld, sharedStorage, signIn, stateOf, useFakeTime } from './helpers';

useFakeTime();

const picture = (s: SimServices) => JSON.stringify([
  s.account.me(), s.network.myRides('rider'), s.network.myRides('driver'), s.driver.online(), s.driver.currentOffer(), s.review.cases(), s.practice!.speed(),
]);

describe('two tabs at once', () => {
  async function twoTabs() {
    const { memory, tab } = sharedStorage();
    const a = await onboarded({ ...tab(), seed: 1 });
    await pass(SECOND);
    const b = await open({ ...tab(), seed: 2 });
    await pass(SECOND);
    return { a, b, memory };
  }

  it('shows in one what was done in the other, and tells its screens', async () => {
    const { a, b } = await twoTabs();
    let heard = 0;
    b.network.subscribe(() => { heard += 1; });
    const { id } = await book(a);
    await pass(10);
    expect(stateOf(b, id)).toBe('searching');
    expect(heard).toBeGreaterThan(0);
    await b.network.act(id, { type: 'cancel', by: 'rider' });
    await pass(10);
    expect(stateOf(a, id)).toBe('cancelled');
  });

  it('agrees on one ride although both play it, and never books two', async () => {
    const { a, b, memory } = await twoTabs();
    const { id } = await rideTo(a, 'ended');
    await pass(100);
    expect(picture(b)).toBe(picture(a));
    expect(b.network.myRides('rider').map((r) => r.id)).toEqual([id]);
    await a.driver.setOnline(true);
    b.practice!.setSpeed(60);
    for (let i = 0; i < 40; i++) {
      await pass(7 * SECOND);
      await pass(50);
      expect(a.review.cases().filter((c) => !c.result).length).toBeLessThanOrEqual(2);
    }
    expect(picture(b)).toBe(picture(a));
    expect(savedWorld(memory).stamp.revision).toBeGreaterThan(10);
  });

  it('becomes quiet: the tabs do not answer each other without end', async () => {
    const { a, b, memory } = await twoTabs();
    await Promise.all([a.account.update({ firstName: 'Bea' }), b.account.update({ firstName: 'Cid' })]);
    await pass(SECOND);
    expect(a.account.me()!.firstName).toBe(b.account.me()!.firstName);
    expect(savedWorld(memory).me!.firstName).toBe(a.account.me()!.firstName);
    const { revision } = savedWorld(memory).stamp;
    await pass(10 * SECOND);
    expect(savedWorld(memory).stamp.revision).toBe(revision);
  });

  it('starts over from the page that could not open anything, and another tab does not undo it', async () => {
    const { memory, tab } = sharedStorage();
    const a = await onboarded({ ...tab(), seed: 1 });
    await rideTo(a, 'in_trip');
    const b = await open({ ...tab(), seed: 2, startClean: true });
    await pass(MINUTE);
    for (const s of [a, b]) expect(s.account.me()).toBeNull();
    expect(savedWorld(memory).me).toBeNull();
  });

  it('knows one person by one id in both, and tells both to forget after starting over', async () => {
    const { memory, tab } = sharedStorage();
    const forgot: string[] = [];
    const a = await onboarded({ ...tab(), seed: 1, forget: () => forgot.push('a') });
    await pass(SECOND);
    const b = await open({ ...tab(), seed: 2, forget: () => forgot.push('b') });
    const { id } = a.account.me()!;
    expect(b.account.me()!.id).toBe(id);
    await book(b);
    await pass(SECOND);
    expect(forgot).toEqual([]);
    memory.data.set('blockassist.trip', 'where the last person was going');
    await b.account.reset();
    await pass(SECOND);
    expect(forgot.sort()).toEqual(['a', 'b']);
    expect(memory.data.has('blockassist.trip')).toBe(false);
    await signIn(a);
    await a.account.update({ firstName: 'Ana', onboarded: true });
    await pass(SECOND);
    expect(a.account.me()!.id).not.toBe(id);
    expect(b.account.me()!.id).toBe(a.account.me()!.id);
  });

  it('starts over in both, and the old state never comes back', async () => {
    const { a, b, memory } = await twoTabs();
    a.practice!.setSpeed(60);
    await rideTo(b, 'ended');
    await pass(HOUR / 60);
    await a.account.reset();
    await signIn(b);
    await b.account.update({ firstName: 'Late' });
    await pass(MINUTE);
    for (const s of [a, b]) expect(s.network.myRides('rider')).toEqual([]);
    expect(b.account.me()).toEqual(a.account.me());
    expect(savedWorld(memory).entries.filter((e) => !e.file)).toEqual([]);
    expect(b.practice!.now()).toBe(a.practice!.now());
  });
});
