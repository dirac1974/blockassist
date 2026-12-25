import { describe, expect, it, vi } from 'vitest';
import { createSimServices } from '../../src/adapters/sim';
import { plainContact, shorten } from '../../src/adapters/sim/contacts';
import { sixDigits } from '../../src/adapters/sim/codes';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { damagedKeyOf, isTestKey, testKeyOf } from '../../src/adapters/wallet/standIn';
import type { Contact } from '../../src/ports';
import { ANA, BEA, HOUR, MINUTE, SECOND, book, memoryStorage, onboarded, open, pass, reload, rideTo, savedWorld, seeded, seededBytes, sharedStorage, signIn, until, useFakeTime } from './helpers';

useFakeTime();

const phone = (value: string): Contact => ({ kind: 'phone', value });
const email = (value: string): Contact => ({ kind: 'email', value });
const wrong = (code: string, by = 1) => String((Number(code) + by) % 1_000_000).padStart(6, '0');
const all = (storage: ReturnType<typeof memoryStorage>) => JSON.stringify([...storage.data]);

describe('a number or an address', () => {
  it('is the same person however it is written', () => {
    for (const same of ['7025550134', '(702) 555-0134', '+1 702.555.0134', '1-702-555-0134', ' +17025550134 ']) expect(plainContact(phone(same))).toBe('+17025550134');
    expect(plainContact(email(' Rosa.M@Example.COM '))).toBe('rosa.m@example.com');
    expect(plainContact(phone('+52 55 1234 5678'))).toBe('+525512345678');
  });

  it('is refused if nothing could be sent to it', () => {
    for (const bad of ['', '555-0134', '702555013', '70255501345', 'call me', '+52 12', '7025550134 ext 5']) expect(plainContact(phone(bad)), bad).toBeNull();
    for (const bad of ['', 'rosa', 'rosa@', '@example.com', 'rosa@example', 'ro sa@example.com', 'a@b@c.com', 'rosa@example..com']) expect(plainContact(email(bad)), bad).toBeNull();
  });

  it('is shown shortened', () => {
    expect(shorten('+17025550134')).toBe('(•••) •••-0134');
    expect(shorten('rosa.m@example.com')).toBe('r•••@example.com');
    expect(shorten('+525512345678')).toBe('+••• ••• 5678');
  });
});

describe('signing in', () => {
  it('needs the code, and everything about the person is there at once', async () => {
    const s = await open();
    expect([s.signIn.session(), s.signIn.pending(), s.signIn.returning(), s.account.me(), s.money.free(), s.money.lines(), s.money.accountNumber()]).toEqual([null, null, false, null, 0, [], null]);
    const { practiceCode, againAt } = await s.signIn.start(ANA);
    expect(practiceCode).toMatch(/^\d{6}$/);
    expect(s.signIn.pending()).toEqual({ contact: ANA, practiceCode, againAt });
    expect(s.signIn.session()).toBeNull();
    const heard: unknown[] = [];
    const off = s.signIn.subscribe(() => heard.push([s.signIn.session()?.contact ?? null, s.signIn.pending(), s.money.free()]));
    expect(await s.signIn.confirm(practiceCode!)).toEqual({ isNew: true });
    off();
    expect(heard.at(-1)).toEqual(['(•••) •••-0134', null, 100_00]);
    for (const [who, pending, free] of heard as [string | null, unknown, number][]) expect([pending === null, free > 0]).toEqual([who !== null, who !== null]); // never half of it
    expect(s.signIn.returning()).toBe(true);
    expect(s.money.accountNumber()).toMatch(/^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  });

  it('takes a code with spaces, and a second tap gets the same answer', async () => {
    const s = await open();
    const { practiceCode } = await s.signIn.start(ANA);
    const typed = `${practiceCode!.slice(0, 3)} ${practiceCode!.slice(3)}`;
    expect(await Promise.all([s.signIn.confirm(typed), s.signIn.confirm(typed)])).toEqual([{ isNew: true }, { isNew: true }]);
  });

  it('gives five tries', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    await expect(s.signIn.confirm('123456')).rejects.toMatchObject({ code: 'code_expired' });
    const { practiceCode } = await s.signIn.start(ANA);
    for (const attemptsLeft of [4, 3, 2, 1]) await expect(s.signIn.confirm(wrong(practiceCode!, attemptsLeft))).rejects.toMatchObject({ code: 'wrong_code', attemptsLeft });
    await expect(s.signIn.confirm(wrong(practiceCode!))).rejects.toMatchObject({ code: 'code_expired' });
    expect(s.signIn.pending()).toBeNull();
    await s.saved();
    expect(all(storage)).not.toContain('555');
    await expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'code_expired' });
    await s.signIn.start(BEA);
    await expect(s.signIn.start(ANA)).rejects.toMatchObject({ code: 'too_many_codes' }); // more tries cost a wait
    expect(s.signIn.session()).toBeNull();
  });

  it('counts the tries also across a reload', async () => {
    const storage = memoryStorage();
    let s = await open({ storage });
    const { practiceCode } = await s.signIn.start(ANA);
    for (const attemptsLeft of [4, 3, 2]) {
      await expect(s.signIn.confirm(wrong(practiceCode!))).rejects.toMatchObject({ attemptsLeft });
      s = await reload(s, { storage, seed: 10 + attemptsLeft });
      expect(s.signIn.pending()).toMatchObject({ contact: ANA, practiceCode });
    }
    expect(await s.signIn.confirm(practiceCode!)).toEqual({ isNew: true });
  });

  it('makes somebody wait for another code, but not if the contact was wrong', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    const first = await s.signIn.start(ANA);
    expect(first.againAt).toBe(Date.now() + 30 * SECOND);
    await expect(s.signIn.start(phone('702-555-0134'))).rejects.toMatchObject({ code: 'too_many_codes' });
    await s.signIn.start(phone('702-555-0135'));
    await expect(s.signIn.start(ANA)).rejects.toMatchObject({ code: 'too_many_codes' }); // another contact in between ends no wait
    expect(s.signIn.pending()?.contact.value).toBe('702-555-0135');
    await s.signIn.cancel();
    await expect(s.signIn.start(ANA)).rejects.toMatchObject({ code: 'too_many_codes' });
    await pass(30 * SECOND);
    await s.saved();
    expect(savedWorld(storage).waits).toEqual([]); // and nobody can find out later who asked
    const last = await s.signIn.start(ANA);
    expect(last.practiceCode).not.toBe(first.practiceCode);
    await expect(s.signIn.confirm(first.practiceCode!)).rejects.toMatchObject({ code: 'wrong_code' }); // only the newest one works
    await expect(s.signIn.start(phone('12'))).rejects.toMatchObject({ code: 'bad_contact' });
    expect(s.signIn.pending()?.practiceCode).toBe(last.practiceCode);
  });

  it('forgets the code and the full contact after ten real minutes, by itself, however fast practice time goes', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    s.practice!.setSpeed(60);
    const { practiceCode } = await s.signIn.start(ANA);
    await pass(10 * MINUTE - SECOND);
    expect(s.signIn.pending()?.practiceCode).toBe(practiceCode);
    const heard: unknown[] = [];
    s.signIn.subscribe(() => heard.push(s.signIn.pending()));
    await pass(2 * SECOND);
    expect(heard).toEqual([null]);
    await expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'code_expired' });
    await s.saved();
    expect(all(storage)).not.toContain('555');
  });

  it('forgets them also if the app was closed, or the clock of the phone set back', async () => {
    for (const later of [HOUR, -HOUR]) {
      const storage = memoryStorage();
      const s = await open({ storage });
      await s.signIn.start(ANA);
      await s.saved();
      s.stop();
      vi.setSystemTime(Date.now() + later);
      const again = await open({ storage, seed: 2 });
      expect(again.signIn.pending()).toBeNull();
      await again.saved();
      expect(all(storage)).not.toContain('555');
    }
  });

  it('keeps the full contact nowhere once it is used', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    for (const contact of [ANA, BEA]) {
      await pass(30 * SECOND);
      await signIn(s, contact);
      await s.saved();
      expect(all(storage)).not.toMatch(/702|555|bea@/i);
      await s.signIn.start(phone('702 555 0199'));
      await s.saved();
      expect(all(storage)).toContain('0199');
      await s.signIn.signOut();
      await s.saved();
      expect(all(storage)).not.toContain('0199');
    }
  });

  it('does not sign in with a code from before starting over, and leaves no key behind', async () => {
    const memory = memoryStorage();
    let slow = false;
    const storage = { ...memory, setItem: async (k: string, v: string) => { if (slow && isTestKey(k)) await new Promise((r) => setTimeout(r, SECOND)); await memory.setItem(k, v); } };
    const s = await open({ storage });
    const { practiceCode } = await s.signIn.start(ANA);
    slow = true;
    const late = expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'code_expired' });
    await s.account.reset();
    await pass(2 * SECOND);
    await late;
    expect(s.signIn.session()).toBeNull();
    expect([...memory.data.keys()]).toEqual([STORAGE_KEY]);
  });

  it('forgets the code and the full contact when somebody gives up', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    await s.signIn.cancel(); // nothing to forget
    const { practiceCode } = await s.signIn.start(ANA);
    await s.signIn.cancel();
    expect(s.signIn.pending()).toBeNull();
    await s.saved();
    expect(all(storage)).not.toContain('555');
    await expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'code_expired' });
  });

  it('says so if this phone cannot read the key of somebody it knows', async () => {
    const memory = memoryStorage();
    let broken = false;
    const storage = { ...memory, getItem: (k: string) => (broken ? Promise.reject(new Error('busy')) : memory.getItem(k)) };
    const s = await onboarded({ storage });
    const address = s.money.accountNumber();
    await s.signIn.signOut();
    broken = true;
    const { practiceCode } = await s.signIn.start(ANA);
    const failed = expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'phone_trouble' });
    await pass(5 * SECOND);
    await failed;
    broken = false;
    expect(await s.signIn.confirm(practiceCode!)).toEqual({ isNew: false }); // the same code still works
    expect(s.money.accountNumber()).toBe(address);
  });

  it('makes codes of six digits from the whole range', () => {
    expect(sixDigits((n) => new Uint8Array(n))).toBe('000000');
    expect(sixDigits(() => Uint8Array.from([0, 0, 0, 0, 0, 7]))).toBe('000007');
    expect(sixDigits((n) => new Uint8Array(n).fill(255))).toBe('710655'); // 2^48 - 1
  });
});

describe('the key to the test money', () => {
  const HER_KEY = (storage: ReturnType<typeof memoryStorage>) => [...storage.data.keys()].find(isTestKey)!;
  for (const [what, harm] of Object.entries<(data: Map<string, string>, key: string) => void>({
    damaged: (data, key) => { data.set(key, 'not a key'); },
    'cut short': (data, key) => { data.set(key, data.get(key)!.slice(0, 40)); },
    missing: (data, key) => { data.delete(key); },
  })) {
    it(`is replaced if it is ${what}, and the person is told until they have read it`, async () => {
      const storage = memoryStorage();
      let s = await onboarded({ storage });
      const [address, free] = [s.money.accountNumber(), s.money.free()];
      expect(s.money.newKey()).toBe(false);
      await s.signIn.signOut();
      const key = HER_KEY(storage);
      harm(storage.data, key);
      const left = storage.data.get(key);
      expect(await signIn(s)).toEqual({ isNew: false });
      expect(s.money.accountNumber()).not.toBe(address);
      expect([s.money.newKey(), s.money.free(), s.account.me()!.firstName]).toEqual([true, free, 'Ana']);
      expect(storage.data.get(key)).toMatch(/^[0-9a-f]{64}$/);
      expect(storage.data.get(damagedKeyOf(key.slice(testKeyOf('').length)))).toBe(left);
      s = await reload(s, { storage, seed: 4 });
      await s.signIn.signOut();
      expect(s.money.newKey()).toBe(false); // nobody's
      await signIn(s);
      expect(s.money.newKey()).toBe(true);
      await s.money.newKeyRead();
      s = await reload(s, { storage, seed: 5 });
      expect(s.money.newKey()).toBe(false);
      await s.account.reset();
      await s.saved();
      expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
    });
  }
});

describe('several people on one phone', () => {
  it('finds everything again, and shows nothing of it to anybody else', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const ride = await rideTo(s, 'ended');
    await s.network.act(ride.id, { type: 'all_good', by: 'rider' });
    await s.money.add(20_00);
    storage.data.set('blockassist.trip', 'where Ana was going');
    storage.data.set('blockassist.language', 'es');
    const ana = () => JSON.stringify([s.signIn.session(), s.account.me(), s.network.myRides('rider'), s.money.free(), s.money.held(), s.money.lines(), s.money.accountNumber(), s.review.credits()]);
    const before = ana();
    await s.signIn.signOut();
    const nobody = () => [s.signIn.session(), s.account.me(), s.network.ride(ride.id), s.network.myRides('rider'), s.review.cases(), s.money.free(), s.money.held(), s.money.lines(), s.money.accountNumber(), s.driver.online()];
    expect(nobody()).toEqual([null, null, null, [], [], 0, 0, [], null, false]);
    expect(storage.data.has('blockassist.trip')).toBe(false);
    expect(storage.data.get('blockassist.language')).toBe('es');
    for (const work of [() => book(s), () => s.driver.setOnline(true), () => s.account.update({ firstName: 'X' }), () => s.money.add(100)]) {
      await expect(work()).rejects.toMatchObject({ code: 'signed_out' });
    }

    expect(await signIn(s, BEA)).toEqual({ isNew: true });
    await s.account.update({ firstName: 'Bea', onboarded: true });
    expect(s.network.ride(ride.id)).toBeNull();
    expect(s.money.lines()).toMatchObject([{ kind: 'added', cents: 100_00 }]);
    expect(s.money.accountNumber()).not.toBe(JSON.parse(before)[6]);
    await book(s);

    await s.signIn.signOut();
    expect(await signIn(s, phone('702.555.0134'))).toEqual({ isNew: false });
    expect(ana()).toBe(before);
    expect(await signIn(s, email('BEA@example.com'))).toEqual({ isNew: false }); // straight from one to the other
    expect(s.account.me()!.firstName).toBe('Bea');
    expect(s.network.myRides('rider')).toHaveLength(1);
  });

  it('lets a ride go on while its rider is signed out, as if the app were closed', async () => {
    const s = await onboarded();
    const { id, quote } = await rideTo(s, 'in_trip');
    await s.signIn.signOut();
    await pass((12 + 72) * HOUR);
    await signIn(s);
    expect(s.network.ride(id)).toMatchObject({ state: 'settled', settlement: { how: 'auto' } });
    expect([s.money.free(), s.money.held()]).toEqual([100_00 - quote.totalCents, 0]);
  });

  it('is offline as a driver after coming back, and keeps the drive', async () => {
    const s = await onboarded({}, 'driver');
    await s.driver.setOnline(true);
    await s.signIn.signOut();
    await pass(MINUTE);
    expect(s.driver.currentOffer()).toBeNull();
    await signIn(s);
    expect(s.driver.online()).toBe(false);
  });

  it('ignores an answer that was asked for by somebody else', async () => {
    const s = await onboarded();
    const price = book(s);
    const refused = expect(price).rejects.toMatchObject({ code: expect.stringMatching(/started_over|signed_out|price_gone/) });
    await s.signIn.signOut();
    await signIn(s, BEA);
    await refused;
    expect(s.network.myRides('rider')).toEqual([]);
    expect(s.money.held()).toBe(0);
  });

  it('gives nobody the case that was being looked up for somebody else', async () => {
    const waiting: (() => void)[] = [];
    const base = await open();
    base.stop();
    const s = await createSimServices({
      storage: memoryStorage(), random: seeded(1), randomBytes: seededBytes(1), realNow: Date.now, places: base.places, locator: base.locator,
      router: { route: (from, to) => new Promise((resolve) => { waiting.push(() => resolve({ points: [from, to], meters: 3000, seconds: 400, source: 'live' })); }) },
    });
    const start = async (contact: Contact) => {
      await signIn(s, contact);
      await s.account.update({ firstName: 'X', onboarded: true });
      await pass(SECOND); // less than an answer may take before an estimate is used instead
    };
    await start(ANA);
    const hers = waiting.splice(0);
    expect(hers.length).toBeGreaterThan(0);
    await start(BEA);
    const asked = waiting.length;
    for (let left = hers; left.length > 0; left = waiting.splice(asked)) { // also what those answers ask for next
      left.forEach((answer) => answer());
      await pass(10);
    }
    expect(s.review.cases()).toEqual([]);
    waiting.splice(0).forEach((answer) => answer());
    await until(() => s.review.cases().length > 0); // her own does come
    s.stop();
  });

  it('stays signed in after closing the app, with everybody else kept too', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage });
    await s.signIn.signOut();
    await signIn(s, BEA);
    s = await reload(s, { storage, seed: 9 });
    expect(s.signIn.session()).toEqual({ contact: 'b•••@example.com', samePerson: false });
    expect(await signIn(s, ANA)).toEqual({ isNew: false });
    expect(s.account.me()!.firstName).toBe('Ana');
  });

  it('is the same in every tab', async () => {
    const { memory, tab } = sharedStorage();
    const forgot: string[] = [];
    const a = await onboarded({ ...tab(), seed: 1 });
    await pass(SECOND);
    const b = await open({ ...tab(), seed: 2, forget: () => forgot.push('b') });
    expect(b.signIn.session()).toEqual(a.signIn.session());
    await a.signIn.signOut();
    void b.account.update({ firstName: 'Too late' }).catch(() => {}); // at the same moment
    await pass(SECOND);
    expect([a.signIn.session(), b.signIn.session()]).toEqual([null, null]);
    expect(forgot).toEqual(['b']);
    const { practiceCode } = await a.signIn.start(BEA);
    await pass(SECOND);
    expect(b.signIn.pending()?.practiceCode).toBe(practiceCode);
    await b.signIn.confirm(practiceCode!);
    await pass(SECOND);
    expect(a.signIn.session()).toEqual({ contact: 'b•••@example.com', samePerson: false });
    expect(a.money.accountNumber()).toBe(b.money.accountNumber());
    expect(savedWorld(memory).accounts).toHaveLength(2);
  });

  it('says whether it is the same person as the last one here', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage });
    const same = () => s.signIn.session()?.samePerson;
    expect(same()).toBe(false); // nobody was here before
    await s.signIn.signOut();
    await signIn(s);
    expect(same()).toBe(true);
    await signIn(s, BEA); // straight from one to the other
    s = await reload(s, { storage, seed: 9 });
    expect(same()).toBe(false);
    await signIn(s);
    expect(same()).toBe(false);
  });

  it('gives the next person the time of the wall, not the one somebody else had skipped to', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'ended');
    s.practice!.skipToNextDeadline(id);
    expect(s.practice!.now()).toBeGreaterThan(Date.now() + HOUR);
    await signIn(s, BEA);
    expect(Math.abs(s.practice!.now() - Date.now())).toBeLessThan(SECOND);
  });

  it('has this tab forget half-written words when its person leaves, also straight to somebody else', async () => {
    let forgot = 0;
    const s = await onboarded({ forget: () => { forgot += 1; } });
    expect(forgot).toBe(0);
    await s.signIn.signOut();
    expect(forgot).toBe(1);
    await signIn(s);
    expect(forgot).toBe(1);
    await signIn(s, BEA);
    expect(forgot).toBe(2);
  });

  it('is all gone after starting over, keys included, for everybody', async () => {
    for (const canList of [true, false]) {
      const memory = memoryStorage();
      const storage = canList ? memory : { ...memory, getAllKeys: () => Promise.reject(new Error('busy')) };
      const s = await onboarded({ storage });
      const address = s.money.accountNumber();
      await signIn(s, BEA);
      await s.saved();
      expect([...memory.data.keys()].filter(isTestKey)).toHaveLength(2);
      await s.account.reset();
      await s.saved();
      expect([...memory.data.keys()]).toEqual([STORAGE_KEY]);
      expect([s.signIn.session(), s.signIn.returning()]).toEqual([null, false]);
      expect(await signIn(s)).toEqual({ isNew: true });
      expect(s.money.accountNumber()).not.toBe(address);
    }
  });
});
