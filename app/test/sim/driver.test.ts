import { describe, expect, it } from 'vitest';
import { distanceMeters } from '../../src/adapters/geo/geometry';
import { HOUR, MINUTE, SECOND, driveTo, memoryStorage, onboarded, pass, reach, reload, until, useFakeTime } from './helpers';

useFakeTime();

describe('driving', () => {
  it('goes from an offer to earnings', async () => {
    const s = await onboarded({ script: { riderAfterwards: 'all_good' } }, 'driver');
    await s.driver.setOnline(true);
    const wait = await until(() => s.driver.currentOffer());
    expect(wait).toBeGreaterThanOrEqual(5 * SECOND);
    expect(wait).toBeLessThanOrEqual(10 * SECOND);
    const offer = s.driver.currentOffer()!;
    expect(offer.pickupMeters).toBeGreaterThan(0);
    expect(offer.expiresAt).toBeGreaterThan(s.practice!.now());
    expect(s.network.myRides('driver')).toEqual([]);

    const ride = await s.driver.acceptOffer(offer.ride.id);
    expect(ride).toMatchObject({ id: offer.ride.id, state: 'on_the_way', driver: { id: s.account.me()!.id, firstName: 'Ana', car: { plate: 'DEMO 10' } } });
    expect(s.driver.currentOffer()).toBeNull();
    expect(await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0)).toBeLessThanOrEqual(41 * SECOND);
    await pass(MINUTE);
    expect(s.network.ride(ride.id)!.state).toBe('on_the_way'); // only the driver says "I'm here"
    expect(s.practice!.riderSays(ride.id)).toBeNull();
    await s.network.act(ride.id, { type: 'driver_arrives', by: 'driver' });
    expect(s.network.riderPin(ride.id)).toBeNull(); // the number is on the rider's phone, not on this one
    await until(() => s.practice!.riderSays(ride.id), 6 * SECOND);
    const digits = s.practice!.riderSays(ride.id)!;
    expect(await s.driver.tryPin(ride.id, digits === '1212' ? '2121' : '1212')).toEqual({ ok: false, attemptsLeft: 4 });
    expect(await s.driver.tryPin(ride.id, digits.split('').join(' '))).toEqual({ ok: true, attemptsLeft: 4 });

    expect(await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0)).toBeLessThanOrEqual(61 * SECOND);
    const ended = await s.network.act(ride.id, { type: 'end', by: 'driver' });
    expect(ended.endedMetersFromDropoff).toBeLessThan(30);
    expect(s.driver.earnings()).toMatchObject({ yoursNowCents: 0, arrivingCents: ride.quote.totalCents });
    await reach(s, ride.id, 'settled');
    expect(s.driver.earnings()).toMatchObject({ yoursNowCents: ride.quote.totalCents, arrivingCents: 0, rides: [{ id: ride.id }] });
    await until(() => s.driver.currentOffer()); // still online, so the next one comes
  });

  it('brings another offer after "No thanks", with no penalty, and none when offline', async () => {
    const s = await onboarded({}, 'driver');
    await s.driver.setOnline(true);
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      expect(await until(() => s.driver.currentOffer())).toBeLessThanOrEqual(10 * SECOND);
      seen.add(s.driver.currentOffer()!.ride.id);
      await s.driver.declineOffer(s.driver.currentOffer()!.ride.id);
      expect(s.driver.currentOffer()).toBeNull();
    }
    expect(seen.size).toBe(6);
    await until(() => s.driver.currentOffer());
    await s.driver.setOnline(false);
    expect(s.driver.currentOffer()).toBeNull();
    await expect(s.driver.acceptOffer('gone')).rejects.toMatchObject({ code: 'offer_gone' });
    await pass(MINUTE);
    expect(s.driver.currentOffer()).toBeNull();
    expect(s.driver.earnings().rides).toEqual([]);
  });

  it('never offers a wheelchair ride to a car without a ramp, but offers riders with varied needs', async () => {
    const s = await onboarded({ seed: 5 }, 'driver');
    await s.driver.setOnline(true);
    const needs = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await until(() => s.driver.currentOffer());
      const { ride } = s.driver.currentOffer()!;
      expect(ride.needs.wheelchair).toBe(false);
      needs.add(JSON.stringify(ride.needs));
      await s.driver.declineOffer(s.driver.currentOffer()!.ride.id);
    }
    expect(needs.size).toBeGreaterThanOrEqual(3);
  });

  it('lets an offer go when nobody answers, and asks less often after a while', async () => {
    const s = await onboarded({}, 'driver');
    await s.driver.setOnline(true);
    let offers = 0;
    let last: string | undefined;
    for (let t = 0; t < 2 * HOUR; t += 5 * SECOND) {
      await pass(5 * SECOND);
      const id = s.driver.currentOffer()?.ride.id;
      if (id && id !== last) { offers += 1; last = id; }
    }
    expect(offers).toBeGreaterThan(5);
    expect(offers).toBeLessThan(25);
  });

  it('locks after five wrong numbers and the rider goes', async () => {
    const s = await onboarded({}, 'driver');
    const { id } = await driveTo(s, 'arrived');
    await until(() => s.practice!.riderSays(id));
    const wrong = s.practice!.riderSays(id) === '1357' ? '1358' : '1357';
    for (let left = 4; left >= 0; left--) expect(await s.driver.tryPin(id, wrong)).toEqual({ ok: false, attemptsLeft: left });
    await expect(s.driver.tryPin(id, s.practice!.riderSays(id)!)).rejects.toMatchObject({ code: 'locked' });
    await reach(s, id, 'cancelled');
    expect(s.network.ride(id)).toMatchObject({ cancelledBy: 'rider', settlement: { driverCents: 0 } });
  });

  it('lets the driver cancel on the way, and leave only after ten minutes at the pickup', async () => {
    const s = await onboarded({}, 'driver');
    const first = await driveTo(s, 'on_the_way');
    await s.network.act(first.id, { type: 'cancel', by: 'driver' });
    const { id, arrivedAt } = await driveTo(s, 'arrived');
    await expect(s.network.act(id, { type: 'cancel', by: 'driver' })).rejects.toMatchObject({ code: 'too_early' });
    await until(() => s.practice!.riderSays(id));
    s.practice!.skipToNextDeadline(id);
    expect(s.practice!.now()).toBe(arrivedAt! + 10 * MINUTE);
    await s.network.act(id, { type: 'cancel', by: 'driver' });
    expect(s.network.activeRide('driver')).toBeNull();
  });

  it('has the rider complain when the drive really went wrong', async () => {
    for (const [trip, kind] of [['short', 'wrong_place'], ['late', 'very_late']] as const) {
      const s = await onboarded({}, 'driver');
      s.practice!.setNextTrip(trip);
      const { id, quote } = await driveTo(s, 'ended');
      await reach(s, id, 'agreeing');
      const { problem } = s.network.ride(id)!;
      expect(problem).toMatchObject({ kind, reportedBy: 'rider' });
      expect(problem!.statement.rider).toBeTruthy();
      expect(problem!.askedCents!).toBeGreaterThanOrEqual(problem!.suggestion!.refundCents);
      const agreed = await s.network.act(id, { type: 'accept_offer', by: 'driver', refundCents: problem!.offers[0]!.refundCents });
      expect(agreed.settlement).toMatchObject({ how: 'agreed', driverCents: quote.totalCents - problem!.askedCents! });
    }
  });

  it('keeps the last page of a ride until the driver has left it, also after a reload', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage }, 'driver');
    expect(s.driver.lastRide()).toBeNull();
    const { id } = await driveTo(s, 'in_trip');
    expect(s.driver.lastRide()).toBeNull();
    await s.network.act(id, { type: 'end', by: 'driver' });
    expect(s.driver.lastRide()).toEqual(s.network.ride(id));
    s = await reload(s, { storage });
    expect(s.driver.lastRide()?.id).toBe(id);
    await s.driver.markSeen(id);
    expect(s.driver.lastRide()).toBeNull();
    s = await reload(s, { storage });
    expect(s.driver.lastRide()).toBeNull();
    await expect(s.driver.markSeen('nothing')).rejects.toMatchObject({ code: 'not_found' });
    const next = await driveTo(s, 'on_the_way');
    await s.network.act(next.id, { type: 'cancel', by: 'driver' });
    expect(s.driver.lastRide()).toMatchObject({ id: next.id, state: 'cancelled' });
  });

  it('shows the car of this person, the same one the rider sees', async () => {
    const s = await onboarded({}, 'driver');
    const { driver } = await driveTo(s, 'on_the_way');
    expect(s.driver.car()).toEqual(driver!.car);
    await s.account.reset();
    expect(s.driver.car()).toBeNull();
  });

  it('knows the road to the rider while on the way, and the car stays on it', async () => {
    const s = await onboarded({}, 'driver');
    const { id, pickup } = await driveTo(s, 'on_the_way');
    const way = s.driver.wayToPickup(id)!;
    expect(way.points.length).toBeGreaterThanOrEqual(2);
    expect(s.network.driverPosition(id)!.at).toEqual(way.points[0]);
    await until(() => s.network.driverPosition(id)!.etaSeconds === 0);
    expect(s.driver.wayToPickup(id)).toEqual(way);
    expect(s.network.driverPosition(id)!.at).toEqual(way.points.at(-1));
    expect(distanceMeters(way.points.at(-1)!, pickup.at)).toBeLessThan(100);
    await s.network.act(id, { type: 'driver_arrives', by: 'driver' });
    expect(s.driver.wayToPickup(id)).toBeNull();
  });

  it('brings new offers after a safety hold, whoever asked for help', async () => {
    for (const state of ['on_the_way', 'in_trip'] as const) {
      const s = await onboarded({}, 'driver');
      const { id } = await driveTo(s, state);
      expect(await s.network.act(id, { type: 'safety_report', by: 'driver' })).toMatchObject({ state: 'safety_hold' });
      if (state === 'in_trip') { // the rider is still in the car
        expect(s.network.activeRide('driver')).toMatchObject({ id, state: 'safety_hold', endedAt: null });
        expect(s.driver.lastRide()).toBeNull();
        await pass(20 * SECOND);
        expect(s.driver.currentOffer()).toBeNull();
        await until(() => s.network.driverPosition(id)!.etaSeconds === 0);
        await s.network.act(id, { type: 'end', by: 'driver' });
      }
      expect(s.network.activeRide('driver')).toBeNull();
      expect(s.driver.lastRide()?.id).toBe(id);
      await s.driver.markSeen(id);
      const next = await driveTo(s, 'ended');
      expect(next.id).not.toBe(id);
      expect(s.network.ride(id)!.state).toBe('safety_hold');
    }
  });

  it('keeps no offers coming while the person is riding', async () => {
    const s = await onboarded();
    await s.driver.setOnline(true);
    await until(() => s.driver.currentOffer());
    const { rideTo } = await import('./helpers');
    await rideTo(s, 'in_trip');
    expect(s.driver.currentOffer()).toBeNull();
    await expect(s.driver.acceptOffer('gone')).rejects.toMatchObject({ code: 'offer_gone' });
  });
});
