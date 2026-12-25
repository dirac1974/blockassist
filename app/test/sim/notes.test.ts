import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { ANA, BEA, HOUR, PLACE, book, driveTo, memoryStorage, onboarded, open, pass, reload, rideTo, savedWorld, signIn, until, useFakeTime } from './helpers';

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
