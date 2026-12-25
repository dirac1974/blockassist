import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { backupKey, copiesIn } from '../../src/adapters/sim/storage';
import { ANA, BEA, HOUR, MINUTE, PLACE, book, driveTo, memoryStorage, onboarded, open, pass, reload, rideTo, savedWorld, sharedStorage, signIn, until, useFakeTime } from './helpers';

// Whoever felt in danger may keep the facts for the police. The person beside them must have nothing to notice, and this
// phone may be looked at by others, so a note is in one place only.

useFakeTime();

describe('a note on this phone', () => {
  it('changes nothing in the saved data but the notes, whatever the ride is doing', async () => {
    for (const state of ['on_the_way', 'arrived', 'in_trip', 'ended'] as const) for (const side of ['rider', 'driver'] as const) {
      const storage = memoryStorage();
      const s = await onboarded({ storage }, side);
      const { id } = await (side === 'rider' ? rideTo(s, state) : driveTo(s, state));
      await s.saved();
      const rest = () => { const { notes, stamp: _stamp, clock: _clock, ...others } = savedWorld(storage); return { notes: notes.length, others }; };
      const before = rest();
      await s.notes.keep(id);
      await s.saved();
      expect(rest()).toEqual({ notes: 1, others: before.others });
      s.stop();
    }
  });

  it('is possible while two people settle something, and after the payment, and moves neither', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'ended');
    const asked = await s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    await s.notes.keep(id);
    expect(s.network.ride(id)).toEqual(asked);
    const paid = await s.network.concede(id);
    await pass(HOUR);
    await s.notes.keep(id);
    expect(s.network.ride(id)).toEqual(paid);
    const [newest, first] = s.notes.list();
    expect(newest!.at - first!.at).toBeGreaterThanOrEqual(HOUR);
  });

  it('needs a car: while the app is still looking there is nothing to write down', async () => {
    const s = await onboarded();
    const { id } = await book(s);
    await expect(s.notes.keep(id)).rejects.toMatchObject({ code: 'not_found' });
    expect(s.notes.list()).toEqual([]);
  });

  it('of a driver holds nothing about the rider, not even during the trip', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    const ride = await driveTo(s, 'in_trip');
    await s.notes.keep(ride.id);
    const [note] = s.notes.list();
    expect(note).toMatchObject({ side: 'driver', driver: null, dropoff: null, startedAt: ride.startedAt, car: { plate: ride.driver!.car.plate } });
    for (const secret of [ride.rider.firstName, ride.rider.id, ride.id, ride.pickup.name, ride.dropoff.name, ride.pickup.at.join(), ride.dropoff.at.join()]) {
      expect(JSON.stringify(note), secret).not.toContain(secret);
    }
    await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0);
    await s.network.act(ride.id, { type: 'end', by: 'driver' });
    await s.saved();
    const { notes, entries } = savedWorld(storage);
    const kept = JSON.stringify([notes, entries.filter((e) => e.side === 'driver')]);
    for (const secret of [ride.rider.id, ride.dropoff.name, ride.dropoff.at.join()]) expect(kept, secret).not.toContain(secret);
    expect(s.notes.list()).toEqual([note]);
  });

  it('belongs to one person, and goes with everything else that is erased', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const { id } = await rideTo(s, 'ended');
    await s.notes.keep(id);
    await s.signIn.signOut();
    expect(s.notes.list()).toEqual([]);
    await signIn(s, BEA);
    expect(s.notes.list()).toEqual([]);
    await s.signIn.signOut();
    await signIn(s, ANA);
    expect(s.notes.list()).toHaveLength(1);
    await s.account.reset();
    await s.saved();
    expect(s.notes.list()).toEqual([]);
    expect([...storage.data.values()].join()).not.toContain('"plate":"' + s.network.ride(id)?.driver?.car.plate);
  });

  it('is gone from the saved data once it is deleted', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    await s.notes.keep((await rideTo(s, 'on_the_way')).id);
    await s.notes.remove(s.notes.list()[0]!.id);
    await s.notes.remove('note-none'); // no error: it is not there, as asked
    await s.saved();
    expect(savedWorld(storage).notes).toEqual([]);
  });

  it('is neither lost nor back again when two tabs save at the same moment', async () => {
    const { memory, tab } = sharedStorage();
    const a = await onboarded(tab());
    const { id } = await rideTo(a, 'ended');
    const b = await open({ ...tab(), seed: 2 });
    const everywhere = async () => {
      await pass(50);
      return [a.notes.list(), b.notes.list(), savedWorld(memory).notes].map((notes) => notes.length);
    };
    const busy = (s: typeof a, times: number) => { for (let i = 0; i < times; i += 1) s.practice!.setSpeed(i % 2 ? 1 : 10); }; // the one that has saved more often wins
    for (const [one, other] of [[a, b], [b, a]] as const) for (const more of [0, 1, 2, 5]) {
      const kept = one.notes.keep(id);
      busy(other, more);
      expect(await everywhere(), `kept, the other tab saved ${more} times`).toEqual([1, 1, 1]);
      const gone = one.notes.remove(await kept);
      busy(other, more);
      expect(await everywhere(), `deleted, the other tab saved ${more} times`).toEqual([0, 0, 0]);
      await gone;
    }
    void a.notes.keep(id);
    void b.notes.keep(id);
    expect(await everywhere()).toEqual([2, 2, 2]);
    void a.notes.remove(a.notes.list()[0]!.id);
    void b.notes.remove(b.notes.list()[1]!.id);
    expect(await everywhere()).toEqual([0, 0, 0]);
    const { notesGone } = savedWorld(memory);
    expect(notesGone.length).toBeGreaterThan(0);
    expect(notesGone.join()).toMatch(/^[\w,-]+$/); // ids, and nothing about a ride
    expect(notesGone.join()).not.toContain(id);
  });

  it('is there also when one of the two tabs is closed at that moment', async () => {
    for (const closes of ['the one with the note', 'the other one'] as const) for (const [ahead, more] of [[0, 0], [0, 1], [0, 5], [5, 1]] as const) {
      const { memory, tab } = sharedStorage();
      const a = await onboarded(tab());
      const { id } = await rideTo(a, 'ended');
      const b = await open({ ...tab(), seed: 2 });
      const before = b.practice!.speed();
      for (let i = 0; i < ahead; i += 1) a.practice!.setSpeed(before);
      void a.notes.keep(id);
      for (let i = 0; i < more; i += 1) b.practice!.setSpeed(before);
      await pass(0); // both have written
      const [closed, stays] = closes === 'the other one' ? [b, a] : [a, b];
      closed.stop();
      await pass(50);
      expect([stays.notes.list().length, savedWorld(memory).notes.length], `${closes} closes, they had saved ${ahead} and ${more} times`).toEqual([1, 1]);
      stays.stop();
    }
  });

  it('that was deleted is remembered by its id also after signing out', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const note = await s.notes.keep((await rideTo(s, 'on_the_way')).id);
    await s.notes.remove(note);
    await s.signIn.signOut();
    await signIn(s, ANA);
    await s.saved();
    expect(savedWorld(storage)).toMatchObject({ notes: [], notesGone: [note] });
  });

  it('is there for its person also when another tab signs out at that moment', async () => {
    const { tab } = sharedStorage();
    const a = await onboarded(tab());
    const { id } = await rideTo(a, 'ended');
    const b = await open({ ...tab(), seed: 2 });
    void a.notes.keep(id);
    await b.signIn.signOut();
    await pass(50);
    expect([a.signIn.session(), a.notes.list()]).toEqual([null, []]);
    await signIn(b, BEA);
    expect(b.notes.list()).toEqual([]);
    await b.signIn.signOut();
    await signIn(b, ANA);
    expect(b.notes.list()).toHaveLength(1);
  });

  it('does not come back into an app where everything was erased', async () => {
    const { memory, tab } = sharedStorage();
    const a = await onboarded(tab());
    const { id } = await rideTo(a, 'ended');
    const b = await open({ ...tab(), seed: 2 });
    void a.notes.keep(id);
    await b.account.reset();
    await pass(50);
    expect([a.notes.list(), b.notes.list(), savedWorld(memory).notes]).toEqual([[], [], []]);
  });

  it('that is damaged is left out, and the rest of the data stays', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const { id } = await rideTo(s, 'ended');
    await s.notes.keep(id);
    await s.saved();
    s.stop();
    const world = savedWorld(storage);
    const [good] = world.notes;
    const { notes: _none, ...without } = world;
    for (const [notes, left] of [[[good, { ...good, car: null }, 7], 1], ['x', 0], [undefined, 0]] as const) {
      storage.data.set(STORAGE_KEY, JSON.stringify({ ...without, notes }));
      const again = await open({ storage });
      expect(again.notes.list()).toHaveLength(left);
      expect(again.network.ride(id)!.state).toBe('ended');
      again.stop();
    }
  });

  it('is not in a copy of damaged data, where its person could neither see nor delete it', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const note = await s.notes.keep((await rideTo(s, 'ended')).id);
    const { at } = s.notes.list()[0]!;
    await pass(MINUTE);
    s.practice!.setSpeed(10); // so that the clock that is saved shows another time
    await s.saved();
    s.stop();
    const good = savedWorld(storage);
    const { accounts: [account], ...hers } = good;
    const [entry] = hers.entries;
    const broken = [{ ...entry!, ride: { ...entry!.ride, pickup: null } }];
    const copies = () => copiesIn(storage.data.get(backupKey(STORAGE_KEY)) ?? null);
    for (const [how, text] of [
      ['signed in', JSON.stringify({ ...good, entries: broken })],
      ['signed out', JSON.stringify({ ...good, notes: [], entries: [], me: null, money: [], signedIn: null, accounts: [{ ...account, part: { ...hers, entries: broken } }] })],
      ['another version', JSON.stringify({ ...good, version: 9 })],
      ['cut off after the notes', `${JSON.stringify({ version: 1, notes: hers.notes })},"entries":`],
      ['cut off in a note', JSON.stringify({ version: 1, notes: hers.notes }).slice(0, -90)],
    ] as const) {
      storage.data.clear();
      storage.data.set(STORAGE_KEY, text);
      const t = await open({ storage });
      await t.saved();
      t.stop();
      expect(copies(), how).toHaveLength(1);
      expect(copies()[0], how).toContain('"notes":[]');
      for (const fact of [note, `${at}`]) expect([...storage.data.values()].join(), how).not.toContain(fact);
      // A copy that was made before this was known.
      storage.data.set(backupKey(STORAGE_KEY), JSON.stringify([text]));
      const u = await open({ storage });
      await u.saved();
      u.stop();
      for (const fact of [note, `${at}`]) expect(copies().join(), `${how}, made earlier`).not.toContain(fact);
    }
  });

  it('stays after the ride is long over', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    await s.notes.keep((await rideTo(s, 'ended')).id);
    const kept = s.notes.list();
    await pass(100 * HOUR);
    await s.saved();
    expect((await reload(s, { storage })).notes.list()).toEqual(kept);
    expect(kept[0]!.dropoff).toEqual(PLACE('umc'));
  });
});
