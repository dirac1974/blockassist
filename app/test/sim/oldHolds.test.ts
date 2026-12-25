import { readFileSync } from 'node:fs';
import { clockMs, type Ride } from '@blockassist/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { cleanPractice, type SimServices } from '../../src/adapters/sim';
import { freshPart, type Entry, type World } from '../../src/adapters/sim/world';
import { ANA, BEA, HOUR, MINUTE, memoryStorage, open, pass, reload, savedWorld, signIn, useFakeTime } from './helpers';

// Until RIDE-014 a safety report put the fare on hold, with no end. This world was made by the app as it was before that:
// one ride for each state a report could come from. No hold may go on, and no time to ask for money back may be lost.

const { is, world: before } = JSON.parse(readFileSync(new URL('./fixtures/before-note.json', import.meta.url), 'utf8')) as { is: Record<string, string>; world: World };
const FARE = 950;
const LATER = 2 * 24 * HOUR; // the app was closed for two days
const DAY = 24 * HOUR;
const TRIP = 6 * MINUTE; // practice time runs ahead while the ride under way in this world reaches its end

useFakeTime();

describe('a fare that an earlier version put on hold', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let s: SimServices;
  let now: number;
  const ride = (name: string): Ride => s.network.ride(is[name]!)!;
  const start = async (world: World, wait = LATER) => {
    vi.setSystemTime(world.clock.realAt + wait);
    storage = memoryStorage();
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    s = await open({ storage });
    now = s.practice!.now();
  };
  /** Somebody drives and has reported in the car, which goes on. */
  const heldTrip = (): Entry => {
    const { ride: rode, leg, ...entry } = structuredClone(before.entries.find((e) => e.ride.id === is.in_trip)!);
    return { ...entry, side: 'driver', leg, tasks: [], ride: { ...rode, id: 'drove-trip', rider: { ...rode.rider, id: 'rider-rosa', firstName: 'Rosa' } } };
  };
  beforeEach(() => start(before));

  it('is not on hold any more, on any ride of whoever is here', async () => {
    await s.saved();
    const { accounts: _others, ...hers } = savedWorld(storage);
    expect(JSON.stringify(hers)).not.toMatch(/safety_hold|"held":(null|\{)|unsafe/);
    expect([...storage.data.keys()]).toHaveLength(1); // nothing had to be put aside as damaged
  });

  it('waits a full new payment time from now, with every choice the rider had', async () => {
    for (const name of ['ended', 'note', 'trip_ended']) {
      expect(ride(name), name).toMatchObject({ state: 'ended', settlement: null, endedAt: expect.any(Number) as number });
      expect(ride(name).stateDeadlineAt! - now, name).toBeGreaterThan(clockMs('payoutAfterEndedByPerson') - TRIP);
      expect(ride(name).stateDeadlineAt! - now, name).toBeLessThanOrEqual(clockMs('payoutAfterEndedByPerson'));
    }
    const lines = () => s.money.lines().filter((l) => l.rideId === is.ended).map((l) => l.kind);
    await pass(3 * DAY - TRIP);
    expect([ride('ended').state, ride('trip_ended').state, lines()]).toEqual(['ended', 'ended', ['held']]);
    expect(await s.network.act(is.trip_ended!, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: FARE, statement: null })).toMatchObject({ state: 'agreeing', problem: { askedCents: FARE } });
    await pass(TRIP);
    expect(ride('ended')).toMatchObject({ state: 'settled', settlement: { how: 'auto', driverCents: FARE } });
    expect(lines()).toContain('fare_paid');
  });

  it('keeps what the two had said about something else, and makes no message out of the report', () => {
    expect(ride('note').problem).toMatchObject({ kind: 'something_else', reportedBy: 'rider', askedCents: null, statement: { rider: 'My gloves are in the car', driver: null }, panel: null });
    expect([ride('ended').problem, ride('trip_ended').problem, s.network.ride(is.drove_ended!)!.problem]).toEqual([null, null, null]);
  });

  it('goes back in full if nobody had got in, once', async () => {
    const back = (name: string) => s.money.lines().filter((l) => l.rideId === is[name] && l.kind === 'returned').map((l) => l.cents);
    await pass(MINUTE);
    for (const name of ['on_the_way', 'arrived']) {
      expect(ride(name), name).toMatchObject({ state: 'cancelled', cancelledBy: 'clock', problem: null, settlement: { refundCents: FARE, driverCents: 0 } });
      expect(back(name), name).toEqual([FARE]);
    }
    expect(s.network.ride(is.drove_arrived!)).toMatchObject({ state: 'cancelled', settlement: { driverCents: 0 } });
  });

  it('lets the two go on agreeing for as long as they still had', async () => {
    const spent = 5 * HOUR; // from the question to the report
    const { state, stateDeadlineAt, problem } = ride('agreeing');
    expect(state).toBe('agreeing');
    expect(problem).toMatchObject({ kind: 'something_else', reportedBy: 'rider', askedCents: 700, statement: { rider: 'I waited a long time' } });
    expect(Math.abs(stateDeadlineAt! - now - (clockMs('agreeWindow') - spent))).toBeLessThan(TRIP);
    expect(Math.abs(problem!.deadlineAt - now - (clockMs('disputeDeadline') - spent))).toBeLessThan(TRIP);
    expect(await s.network.act(is.agreeing!, { type: 'offer', by: 'rider', refundCents: 300 })).toMatchObject({ state: 'agreeing' });
    await pass(12 * HOUR);
    expect(['agreeing', 'settled']).toContain(ride('agreeing').state);
  });

  it('asks new neighbors when it had been with them, and keeps the last day for a decision', async () => {
    const old = before.entries.find((e) => e.ride.id === is.panel)!.ride as Ride & { held: { at: number } };
    const left = old.problem!.deadlineAt - old.held.at;
    expect(Math.abs(ride('panel').problem!.deadlineAt - now - left)).toBeLessThan(TRIP);
    expect(ride('panel').problem).toMatchObject({ askedCents: 500, offers: [{ by: 'rider', refundCents: 450 }] });
    await pass(MINUTE);
    expect(ride('panel')).toMatchObject({ state: 'panel', problem: { panel: expect.objectContaining({ round: 0 }) as object } });
    await pass(7 * DAY);
    const { state, settlement } = ride('panel');
    expect(state).toBe('settled');
    expect(settlement!.refundCents + settlement!.driverCents).toBe(FARE);
    expect(settlement!.at).toBeLessThanOrEqual(now + left + MINUTE);
  });

  it('is an ordinary trip again when the car was still on its way', async () => {
    await start(before, 0);
    expect(ride('in_trip')).toMatchObject({ state: 'in_trip', problem: null });
    expect(s.network.activeRide('rider')?.id).toBe(is.in_trip);
    await pass(HOUR);
    expect(ride('in_trip')).toMatchObject({ state: 'ended', endedBy: 'person', settlement: null });
  });

  it('counts the payment from the first opening when that trip has ended since', async () => {
    const { startedAt } = before.entries.find((e) => e.ride.id === is.in_trip)!.ride;
    for (const wait of [3 * DAY, 86 * HOUR, 4 * DAY, 30 * DAY]) {
      s.stop();
      await start(before, wait);
      expect(ride('in_trip'), `${wait}`).toMatchObject({ state: 'ended', endedBy: 'person', settlement: null, problem: null });
      expect(ride('in_trip').endedAt! - startedAt!).toBeLessThan(10 * MINUTE); // that it was late is not made up
      expect(ride('in_trip').endedMetersFromDropoff).toBe(4);
      expect(ride('in_trip').stateDeadlineAt! - now).toBe(clockMs('payoutAfterEndedByPerson'));
    }
    await pass(3 * DAY - MINUTE);
    expect(await s.network.act(is.in_trip!, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: FARE, statement: null })).toMatchObject({ state: 'agreeing' });
  });

  it('still shows that such a trip ended far from the drop-off', async () => {
    const world = structuredClone(before);
    world.entries.find((e) => e.ride.id === is.in_trip)!.leg!.stopShare = 0.5;
    await start(world, 4 * DAY);
    expect(ride('in_trip').endedMetersFromDropoff).toBeGreaterThan(500);
  });

  it('counts the payment of a driver from the first opening, too, when only the clock had ended the trip', async () => {
    await start({ ...before, entries: [heldTrip()] }, 4 * DAY);
    expect(s.network.ride('drove-trip')).toMatchObject({ state: 'ended', endedBy: 'timeout', rider: { firstName: '' }, route: { points: [] } });
    expect(s.network.ride('drove-trip')!.stateDeadlineAt! - now).toBe(clockMs('payoutAfterEndedByTimeout'));
  });

  it('gives a driver back no name and no address, and the pay after the same time', () => {
    const drove = s.network.ride(is.drove_ended!)!;
    expect(drove).toMatchObject({ state: 'ended', rider: { firstName: '' }, route: { points: [] } });
    expect(drove.dropoff).toEqual(drove.pickup);
    expect(drove.stateDeadlineAt! - now).toBeGreaterThan(3 * DAY - TRIP);
    expect(s.driver.earnings().arrivingCents).toBe(drove.quote.totalCents);
  });

  it('starts again for somebody who is signed out, too', async () => {
    await s.signIn.signOut();
    await signIn(s, BEA);
    const hers = s.network.ride(is.bea!)!;
    expect(hers).toMatchObject({ state: 'ended', rider: { firstName: 'Bea' }, problem: null });
    expect(hers.stateDeadlineAt! - s.practice!.now()).toBeGreaterThan(3 * DAY - MINUTE);
    await s.signIn.signOut();
    await signIn(s, ANA);
    expect(ride('ended').state).toBe('ended');
  });

  it('waits for its person: neither the other mode nor somebody else starts the time', async () => {
    s.stop();
    storage = memoryStorage();
    storage.data.set(STORAGE_KEY, JSON.stringify(before));
    await cleanPractice(storage, before.clock.realAt + HOUR); // the app was opened with a town
    expect(JSON.stringify(savedWorld(storage).entries)).toContain('safety_hold');
    vi.setSystemTime(before.clock.realAt + 4 * DAY);
    await cleanPractice(storage, Date.now());
    s = await open({ storage });
    expect(ride('ended').stateDeadlineAt! - s.practice!.now()).toBe(clockMs('payoutAfterEndedByPerson'));
    await pass(4 * DAY); // Ana's app is open all the time
    await s.signIn.signOut();
    await signIn(s, BEA);
    const hers = s.network.ride(is.bea!)!;
    expect(hers).toMatchObject({ state: 'ended', settlement: null });
    expect(hers.stateDeadlineAt! - s.practice!.now()).toBe(clockMs('payoutAfterEndedByPerson'));
  });

  it('keeps no rider for a driver who is signed out, once that trip is over by the clock', async () => {
    const [ana, bea] = [before.accounts.find((a) => a.id === before.signedIn)!, before.accounts.find((a) => a.id !== before.signedIn)!];
    const away = (entries: Entry[]): World => ({ ...before, accounts: [ana, { ...bea, part: { ...bea.part!, clock: before.clock, entries } }] });
    const kept = async () => { await s.saved(); return JSON.stringify(savedWorld(storage).accounts); };
    await start(away([heldTrip()]), HOUR);
    expect(await kept()).toContain('Rosa'); // she may still be in the car
    await pass(12 * HOUR);
    for (const secret of ['Rosa', heldTrip().ride.dropoff.name]) expect(await kept(), secret).not.toContain(secret);
    expect(await kept()).toContain('safety_hold');
    s.stop();
    const { stamp, version } = before; // nobody is signed in, so nothing else wakes the app
    const alone: World = { ...freshPart(before.clock.realAt), stamp, version, code: null, unclaimed: null, signedIn: null, accounts: away([heldTrip()]).accounts.slice(1) };
    await start(alone, HOUR);
    expect(await kept()).toContain('Rosa');
    await pass(12 * HOUR);
    expect(await kept()).not.toContain('Rosa');
    storage = memoryStorage();
    storage.data.set(STORAGE_KEY, JSON.stringify(away([heldTrip()])));
    await cleanPractice(storage, before.clock.realAt + DAY);
    expect(storage.data.get(STORAGE_KEY)).not.toMatch(/Rosa/);
  });

  it('keeps what a rider wrote no longer than a problem can last, for a driver who does not come back', async () => {
    const [ana, bea] = [before.accounts.find((a) => a.id === before.signedIn)!, before.accounts.find((a) => a.id !== before.signedIn)!];
    const { ride: asked, ...entry } = structuredClone(before.entries.find((e) => e.ride.id === is.agreeing)!);
    const drove: Entry = { ...entry, side: 'driver', ride: { ...asked, id: 'drove-asked' } };
    const world = (): World => ({ ...before, accounts: [ana, { ...bea, part: { ...bea.part!, clock: before.clock, entries: [drove] } }] });
    const words = 'I waited a long time';
    const herPart = () => JSON.stringify(savedWorld(storage).accounts);
    s.stop();
    for (const [days, there] of [[9, true], [11, false]] as const) {
      storage = memoryStorage();
      storage.data.set(STORAGE_KEY, JSON.stringify(world()));
      await cleanPractice(storage, before.clock.realAt + days * DAY);
      expect(herPart().includes(words), `in the other mode, ${days} days`).toBe(there);
    }
    await start(world(), 9 * DAY);
    expect(herPart()).toContain(words);
    await pass(2 * DAY);
    await s.saved();
    expect(herPart()).not.toContain(words);
    await s.signIn.signOut();
    await signIn(s, BEA);
    expect(s.network.ride('drove-asked')).toMatchObject({ state: 'agreeing', problem: { askedCents: 700, statement: { rider: '' } } });
  });

  it('starts again only once: opening the app does not move the payment', async () => {
    const at = ride('ended').stateDeadlineAt;
    await pass(5 * HOUR);
    await s.saved();
    s = await reload(s, { storage });
    expect(ride('ended').stateDeadlineAt).toBe(at);
  });

  it('is found in rides from before it was written down when a hold began', async () => {
    const older = structuredClone(before);
    for (const { ride: r } of older.entries) delete (r as Partial<Ride & { held: unknown }>).held;
    await start(older);
    expect(ride('ended')).toMatchObject({ state: 'ended', settlement: null });
    expect(ride('on_the_way').state).toBe('cancelled');
    expect(ride('agreeing')).toMatchObject({ state: 'agreeing', problem: { askedCents: 700 } });
    const accounts = readFileSync(new URL('./fixtures/before-accounts.json', import.meta.url), 'utf8');
    const oldest = JSON.parse(accounts) as World;
    const held = oldest.entries.filter((e) => (e.ride.state as string) === 'safety_hold');
    expect(held).toHaveLength(1);
    await start(oldest);
    await signIn(s);
    expect(s.network.ride(held[0]!.ride.id)!.state).not.toBe('safety_hold');
    await s.saved();
    expect(JSON.stringify(savedWorld(storage))).not.toContain('safety_hold');
  });
});
