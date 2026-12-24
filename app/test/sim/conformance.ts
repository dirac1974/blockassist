import { availableActions } from '@blockassist/core';
import type { Needs, Place, Ride, RideState, Role } from '@blockassist/core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Services } from '../../src/ports';

/**
 * What every set of adapters must do, whatever is behind it. A live adapter runs the same tests by giving a harness
 * whose other side (drivers, riders, neighbors) is played by helpers.
 */
export interface Harness {
  services: Services; // a person who has finished the welcome and has no rides
  trip: { pickup: Place; dropoff: Place };
  /** Lets time pass until `done`, or fails. */
  until(done: () => unknown): Promise<unknown>;
  /** The digits the rider says to this person, the driver. */
  hearNumber(rideId: string): Promise<string>;
  /** The driver of this ride, also a rider's trip under way, reports a safety problem. */
  otherAsksForSafety(rideId: string): Promise<Services>;
  signIn(services: Services): Promise<unknown>;
  /** The same person after closing and opening the app. */
  reopen(): Promise<Services>;
  close(): void;
}

const NEEDS: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };
const UNDER_WAY: unknown = expect.stringMatching(/^(searching|on_the_way)$/); // where time goes on by itself, a driver may say yes at once

/** `notYet`: promises these adapters cannot keep so far, by the name of the test, each with its reason. */
export function describeServices(name: string, start: () => Promise<Harness>, notYet: Readonly<Record<string, string>> = {}): void {
  describe(`${name} keeps the promises of the ports`, () => {
    const names = new Set<string>();
    const promise = (what: string, test: () => Promise<void>): void => {
      names.add(what);
      if (Object.hasOwn(notYet, what)) it.skip(`${what} (not yet: ${notYet[what]})`, test);
      else it(what, test);
    };
    let h: Harness | null = null;
    afterEach(() => { h?.close(); h = null; });
    const begin = async () => (h = await start());

    const book = async ({ services: s, trip }: Harness): Promise<Ride> => {
      const { quote, pickupMinutes } = await s.network.quote(trip.pickup, trip.dropoff, NEEDS);
      return s.network.book({ ...trip, needs: NEEDS, quoteId: quote.id, pickupMinutes });
    };
    const reach = (x: Harness, id: string, state: RideState) => x.until(() => x.services.network.ride(id)?.state === state);
    const rideTo = async (x: Harness, state: RideState): Promise<Ride> => {
      const { id } = await book(x);
      const steps: RideState[] = ['searching', 'on_the_way', 'arrived', 'in_trip', 'ended'];
      for (let i = 0; i < steps.indexOf(state); i += 1) { // time may have gone past a step already
        await x.until(() => steps.indexOf(x.services.network.ride(id)!.state) >= i);
      }
      await reach(x, id, state);
      return x.services.network.ride(id)!;
    };

    promise('gives a price whose lines add up, and books at exactly that price', async () => {
      const x = await begin();
      const { quote, route, pickupMinutes } = await x.services.network.quote(x.trip.pickup, x.trip.dropoff, NEEDS);
      expect(quote.lines.reduce((sum, l) => sum + l.cents, 0)).toBe(quote.totalCents);
      expect(route.points.length).toBeGreaterThanOrEqual(2);
      expect(pickupMinutes).toBeGreaterThan(0);
      const ride = await x.services.network.book({ ...x.trip, needs: NEEDS, quoteId: quote.id, pickupMinutes });
      expect(ride).toMatchObject({ state: UNDER_WAY, quote, needs: NEEDS, settlement: null });
      expect(x.services.network.ride(ride.id)).toEqual(ride);
    });

    promise('refuses an unknown price and a second ride at the same time', async () => {
      const x = await begin();
      await expect(x.services.network.book({ ...x.trip, needs: NEEDS, quoteId: 'nothing', pickupMinutes: 5 })).rejects.toMatchObject({ code: 'price_gone' });
      await book(x);
      await expect(book(x)).rejects.toMatchObject({ code: 'already_active' });
    });

    promise('takes a rider all the way, and tells listeners about each step', async () => {
      const x = await begin();
      const { network } = x.services;
      const seen = new Set<string>();
      const off = network.subscribe(() => { const r = network.myRides('rider')[0]; if (r) seen.add(r.state); });
      const { id, quote } = await rideTo(x, 'ended');
      const paid = await network.act(id, { type: 'all_good', by: 'rider' });
      expect([...seen].filter((state) => state !== 'searching')).toEqual(['on_the_way', 'arrived', 'in_trip', 'ended', 'settled']);
      expect(paid.settlement).toMatchObject({ how: 'all_good', refundCents: 0, driverCents: quote.totalCents });
      off();
      seen.clear();
      await book(x);
      expect(seen.size).toBe(0);
    });

    promise('shows the number only to the rider and only while the driver is there', async () => {
      const x = await begin();
      const { network } = x.services;
      const { id } = await rideTo(x, 'on_the_way');
      expect(network.riderPin(id)).toBeNull();
      await reach(x, id, 'arrived');
      expect(network.riderPin(id)).toMatch(/^\d{4}$/);
      await reach(x, id, 'in_trip');
      expect(network.riderPin(id)).toBeNull();
    });

    promise('knows where the car is only while it matters', async () => {
      const x = await begin();
      const { network } = x.services;
      const { id } = await book(x);
      expect(network.driverPosition(id)).toBeNull();
      await reach(x, id, 'on_the_way');
      const position = network.driverPosition(id)!;
      expect(position.etaSeconds).toBeGreaterThan(0);
      expect(position.bearing).toBeGreaterThanOrEqual(0);
      expect(position.bearing).toBeLessThanOrEqual(360);
      await reach(x, id, 'ended');
      expect(network.driverPosition(id)).toBeNull();
    });

    promise('allows exactly what the rules allow', async () => {
      const x = await begin();
      const { network } = x.services;
      const { id, bookedAt } = await book(x);
      expect(availableActions(network.ride(id)!, 'rider', bookedAt)).toEqual(['cancel']);
      await expect(network.act(id, { type: 'all_good', by: 'rider' })).rejects.toMatchObject({ code: 'not_allowed_now' });
      await expect(network.act(id, { type: 'cancel', by: 'driver' })).rejects.toMatchObject({ code: 'wrong_person' });
      await expect(network.act('nothing', { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'not_found' });
      expect(await network.act(id, { type: 'cancel', by: 'rider' })).toMatchObject({ state: 'cancelled', settlement: { driverCents: 0 } });
      expect(network.activeRide('rider')).toBeNull();
      expect(network.ride('nothing')).toBeNull();
    });

    promise('takes a driver from the offer to the earnings', async () => {
      const x = await begin();
      const { driver, network } = x.services;
      await expect(driver.acceptOffer('nothing')).rejects.toMatchObject({ code: 'offer_gone' });
      await driver.setOnline(true);
      await x.until(() => driver.currentOffer());
      const offered = driver.currentOffer()!.ride.id;
      await expect(driver.acceptOffer('another')).rejects.toMatchObject({ code: 'offer_gone' });
      await expect(driver.declineOffer('another')).rejects.toMatchObject({ code: 'offer_gone' });
      expect(driver.currentOffer()?.ride.id).toBe(offered);
      const { id, quote } = await driver.acceptOffer(offered);
      expect(network.activeRide('driver')).toMatchObject({ id, driver: { id: x.services.account.me()!.id, car: driver.car() } });
      expect(driver.wayToPickup(id)!.points.length).toBeGreaterThanOrEqual(2);
      expect(driver.currentOffer()).toBeNull();
      await network.act(id, { type: 'driver_arrives', by: 'driver' });
      expect(network.riderPin(id)).toBeNull();
      expect(driver.wayToPickup(id)).toBeNull();
      const digits = await x.hearNumber(id);
      const wrong = digits === '1357' ? '1358' : '1357';
      expect(await driver.tryPin(id, wrong)).toEqual({ ok: false, attemptsLeft: 4 });
      expect(await driver.tryPin(id, digits)).toMatchObject({ ok: true });
      expect((await network.act(id, { type: 'end', by: 'driver' })).state).toBe('ended');
      expect(driver.earnings()).toMatchObject({ yoursNowCents: 0, arrivingCents: quote.totalCents, rides: [{ id }] });
      expect(driver.lastRide()?.id).toBe(id);
      await driver.markSeen(id);
      expect(driver.lastRide()).toBeNull();
    });

    promise('holds a safety report back from everybody', async () => {
      const x = await begin();
      const { id } = await rideTo(x, 'on_the_way');
      const held = await x.services.network.act(id, { type: 'safety_report', by: 'rider' });
      expect(held).toMatchObject({ state: 'safety_hold', settlement: null, problem: { panel: null } });
      expect((await book(x)).state).toEqual(UNDER_WAY); // and it does not keep the person from riding
    });

    promise('does not say who asked for safety help', async () => {
      const x = await begin();
      const { id } = await rideTo(x, 'on_the_way');
      const { network } = await x.otherAsksForSafety(id);
      for (const ride of [network.ride(id)!, network.myRides('rider')[0]!]) {
        expect(ride.state).toBe('safety_hold');
        expect(JSON.stringify(ride)).not.toMatch(/reportedBy|unsafe|reportedAt/);
      }
    });

    promise('lets a trip go on after a safety report, and is over with it when the car has arrived', async () => {
      const x = await begin();
      const { network } = x.services;
      const { id } = await rideTo(x, 'in_trip');
      await network.act(id, { type: 'safety_report', by: 'rider' });
      expect(network.activeRide('rider')).toMatchObject({ id, state: 'safety_hold', endedAt: null, held: { from: 'in_trip', by: 'rider' }, problem: { kind: 'unsafe' } });
      const before = network.driverPosition(id)!;
      await x.until(() => network.driverPosition(id)!.etaSeconds < before.etaSeconds);
      await network.act(id, { type: 'safety_report', by: 'rider' }); // again: no error
      await x.until(() => network.ride(id)!.endedAt !== null);
      expect(network.ride(id)).toMatchObject({ state: 'safety_hold', settlement: null, stateDeadlineAt: null });
      expect(network.driverPosition(id)).toBeNull();
      expect(network.activeRide('rider')).toBeNull();
      expect((await book(x)).state).toEqual(UNDER_WAY);
    });

    promise('shows an ordinary trip while the person who reported is still in the car', async () => {
      const x = await begin();
      const { id } = await rideTo(x, 'in_trip');
      const plain = x.services.network.ride(id)!;
      const { network } = await x.otherAsksForSafety(id);
      expect(network.ride(id)).toEqual(plain);
      expect(network.activeRide('rider')).toEqual(plain);
      expect(network.driverPosition(id)).not.toBeNull();
      await x.until(() => network.ride(id)!.state !== 'in_trip');
      const { state, held, endedAt, problem } = network.ride(id)!;
      expect({ state, held, problem }).toEqual({ state: 'safety_hold', held: { from: 'in_trip', at: endedAt }, problem: null });
      expect(network.activeRide('rider')).toBeNull();
    });

    promise('does not say who the reviewers are', async () => {
      const x = await begin();
      const { network } = x.services;
      const { id } = await rideTo(x, 'ended');
      await network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 100, statement: null });
      const shown = [await network.act(id, { type: 'ask_panel', by: 'rider' })];
      const off = network.subscribe(() => shown.push(network.ride(id)!, network.myRides('rider')[0]!));
      await x.until(() => {
        x.services.practice?.skipToNextDeadline(id); // the draw alone is a day away
        return network.ride(id)!.state === 'settled';
      });
      off();
      const seats = shown.flatMap((r) => r.problem?.panel?.seats ?? []);
      expect(seats.length).toBeGreaterThan(0);
      for (const s of seats) expect(s).toMatchObject({ reviewerId: expect.stringMatching(/^seat-\d$/), vote: null, reason: null });
    });

    promise('lets a neighbor answer a case once, or step aside', async () => {
      const x = await begin();
      const { review } = x.services;
      const waiting = () => review.cases().filter((c) => c.myVote === null && !c.result);
      const asked = () => x.until(() => {
        if (waiting().length === 0) x.services.practice?.skipToNextDeadline(null); // where there are draws, the lot does not always fall on this person
        return waiting().length > 0;
      });
      await asked();
      const [first] = waiting();
      expect(Object.keys(first!).sort()).toEqual(['actual', 'askedCents', 'closesAt', 'fareCents', 'id', 'kind', 'myVote', 'offeredCents', 'phoneMustSend', 'pickupLateMinutes', 'planned', 'plannedSketch', 'result', 'seat', 'sketch', 'statements', 'when']);
      for (const { x: across, y: down } of [...first!.sketch, ...first!.plannedSketch]) expect(Math.min(across, down) >= 0 && Math.max(across, down) <= 1).toBe(true);
      await review.vote(first!.id, 2500, null);
      expect(review.credits()).toBe(100);
      await expect(review.vote(first!.id, 2500, null)).rejects.toMatchObject({ code: 'already_voted' });
      await asked();
      const other = waiting()[0]!.id;
      await review.recuse(other);
      expect(review.cases().some((c) => c.id === other)).toBe(false);
    });

    promise('remembers after closing the app', async () => {
      const x = await begin();
      await x.services.account.update({ firstName: 'Bea', needs: { ...NEEDS, walker: true } });
      const { id } = await rideTo(x, 'on_the_way');
      const before = x.services.network.ride(id);
      const again = await x.reopen();
      expect(again.network.ride(id)).toEqual(before);
      expect(again.network.activeRide('rider' satisfies Role)?.id).toBe(id);
      expect(again.account.me()).toMatchObject({ firstName: 'Bea', needs: { walker: true }, onboarded: true });
    });

    promise('gives every account its own id, the same after closing the app', async () => {
      const x = await begin();
      const { id } = x.services.account.me()!;
      expect((await rideTo(x, 'on_the_way')).rider.id).toBe(id);
      const again = await x.reopen();
      expect(again.account.me()!.id).toBe(id);
      await again.account.reset();
      await x.signIn(again);
      await again.account.update({ firstName: 'Bea', onboarded: true });
      expect(again.account.me()!.id).not.toBe(id);
    });

    promise('forgets who was signing in when they give up, and knows the same person again', async () => {
      const { services: s, ...x } = await begin();
      await s.signIn.signOut();
      await s.signIn.start({ kind: 'phone', value: '702 555 0188' });
      expect(s.signIn.pending()).not.toBeNull();
      await s.signIn.cancel();
      expect([s.signIn.pending(), s.signIn.session()]).toEqual([null, null]);
      await x.signIn(s);
      expect(s.signIn.session()).toMatchObject({ samePerson: true });
      expect(s.money.newKey()).toBe(false);
    });

    promise('is honest about what it is', async () => {
      const { services } = await begin();
      const { practice } = services.network.capabilities();
      expect(practice).toBe(services.practice !== null);
      if (practice) expect(services.review.community().simulated).toBe(true);
    });
    it('names only tests that exist as not yet kept', () => { expect(Object.keys(notYet).filter((n) => !names.has(n))).toEqual([]); });
  });
}
