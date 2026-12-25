import { SIGN_WORDS } from '@blockassist/core';
import { describe, expect, it } from 'vitest';
import { CAST_DRIVERS } from '../../src/adapters/sim/cast';
import { distanceMeters } from '../../src/adapters/geo/geometry';
import { MINUTE, NEEDS, PLACE, SECOND, book, onboarded, pass, reach, rideTo, stateOf, until, useFakeTime } from './helpers';

useFakeTime();

describe('taking a ride', () => {
  it('goes from the price to a paid ride, and nobody waits long', async () => {
    const s = await onboarded();
    const { quote, pickupMinutes } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
    const booked = await s.network.book({ pickup: PLACE('home'), dropoff: PLACE('umc'), needs: NEEDS, quoteId: quote.id, pickupMinutes });
    expect(booked).toMatchObject({ state: 'searching', driver: null, quote });
    expect(s.network.activeRide('rider')?.id).toBe(booked.id);

    const search = await reach(s, booked.id, 'on_the_way');
    expect(search).toBeGreaterThanOrEqual(3 * SECOND);
    expect(search).toBeLessThanOrEqual(6.2 * SECOND);
    const ride = s.network.ride(booked.id)!;
    expect(SIGN_WORDS).toContain(ride.signWord);
    expect(ride.driver?.car.plate).toMatch(/^DEMO \d\d$/);
    expect(ride.promisedPickupAt! - ride.acceptedAt!).toBe(pickupMinutes * MINUTE);
    expect(s.network.riderPin(booked.id)).toBeNull();

    const first = s.network.driverPosition(booked.id)!;
    expect(first.etaSeconds / 60).toBeLessThanOrEqual(pickupMinutes);
    const drive = await reach(s, booked.id, 'arrived');
    expect(drive).toBeGreaterThanOrEqual(24 * SECOND);
    expect(drive).toBeLessThanOrEqual(41 * SECOND);
    const arrived = s.network.ride(booked.id)!;
    expect(arrived.arrivedAt!).toBeLessThanOrEqual(arrived.promisedPickupAt!);
    expect(s.network.driverPosition(booked.id)).toMatchObject({ at: PLACE('home').at, etaSeconds: 0 });

    expect(s.network.riderPin(booked.id)).toMatch(/^\d{4}$/);
    const typing = await reach(s, booked.id, 'in_trip');
    expect(typing).toBeGreaterThanOrEqual(7 * SECOND);
    expect(typing).toBeLessThanOrEqual(12.2 * SECOND);
    expect(s.network.riderPin(booked.id)).toBeNull();

    const trip = await reach(s, booked.id, 'ended');
    expect(trip).toBeGreaterThanOrEqual(44 * SECOND);
    expect(trip).toBeLessThanOrEqual(61 * SECOND);
    const ended = s.network.ride(booked.id)!;
    // The receipt shows believable times: as long as the route takes, not as long as the demo took.
    expect(ended.endedAt! - ended.startedAt!).toBe(ended.route.seconds * SECOND);
    expect(ended.endedMetersFromDropoff).toBeLessThan(30);
    expect(s.network.activeRide('rider')).toBeNull();

    const paid = await s.network.act(booked.id, { type: 'all_good', by: 'rider' });
    expect(paid.settlement).toMatchObject({ how: 'all_good', refundCents: 0, driverCents: quote.totalCents });
    expect(s.network.myRides('rider').map((r) => r.id)).toEqual([booked.id]);
    expect(s.account.me()).toMatchObject({ ridesCompleted: 1, ridesAllGood: 1 });
  });

  it('moves the car along the route, always closer and never jumping', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'on_the_way');
    let last = s.network.driverPosition(id)!;
    let steps = 0;
    while (stateOf(s, id) === 'on_the_way') {
      await pass(500);
      if (stateOf(s, id) !== 'on_the_way') break;
      const next = s.network.driverPosition(id)!;
      expect(next.etaSeconds).toBeLessThanOrEqual(last.etaSeconds);
      expect(distanceMeters(last.at, next.at)).toBeLessThan(250);
      expect(next.bearing).toBeGreaterThanOrEqual(0);
      last = next;
      steps += 1;
    }
    expect(steps).toBeGreaterThan(40);
    expect(distanceMeters(last.at, PLACE('home').at)).toBeLessThan(250);
  });

  it('gives a wheelchair ride only to a car that takes one', async () => {
    const able = CAST_DRIVERS.filter((d) => d.car.wheelchairReady).map((d) => d.id);
    expect(able.length).toBeGreaterThan(0);
    for (let seed = 1; seed <= 25; seed++) {
      const s = await onboarded({ seed });
      const ride = await rideTo(s, 'on_the_way', { ...NEEDS, wheelchair: true });
      expect(able).toContain(ride.driver?.id);
    }
  });

  it('looks for another driver when the needs change after the price', async () => {
    for (let seed = 1; seed <= 15; seed++) {
      const s = await onboarded({ seed });
      const { quote } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
      const needs = { ...NEEDS, wheelchair: true };
      const { pickupMinutes } = await s.network.pickupFor(quote.id, needs);
      const { id } = await s.network.book({ pickup: PLACE('home'), dropoff: PLACE('umc'), needs, quoteId: quote.id, pickupMinutes });
      await reach(s, id, 'on_the_way');
      const ride = s.network.ride(id)!;
      expect(ride).toMatchObject({ quote, driver: { car: { wheelchairReady: true } } });
      expect(ride.promisedPickupAt! - ride.acceptedAt!).toBe(pickupMinutes * MINUTE);
    }
  });

  it('never books with another pickup time than the one that was shown', async () => {
    let refused = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = await onboarded({ seed });
      const { quote, pickupMinutes: shown } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
      const trip = { pickup: PLACE('home'), dropoff: PLACE('umc'), needs: { ...NEEDS, wheelchair: true }, quoteId: quote.id };
      let seen = shown;
      const first = await s.network.book({ ...trip, pickupMinutes: shown }).catch((e: { code: string }) => e.code);
      if (typeof first === 'string') {
        refused += 1;
        expect(first).toBe('pickup_changed');
        expect(s.network.myRides('rider')).toEqual([]);
        seen = (await s.network.pickupFor(quote.id, trip.needs)).pickupMinutes;
        expect(seen).not.toBe(shown);
        await s.network.book({ ...trip, pickupMinutes: seen });
      }
      const { id } = s.network.activeRide('rider')!;
      await reach(s, id, 'on_the_way');
      const ride = s.network.ride(id)!;
      expect(ride.quote).toEqual(quote);
      expect(ride.promisedPickupAt! - ride.acceptedAt!).toBe(seen * MINUTE);
      s.stop();
    }
    expect(refused).toBeGreaterThan(5);
  });

  it('keeps its answer about the pickup until the needs change, also when nobody can come', async () => {
    const s = await onboarded({ script: { drivers: CAST_DRIVERS.filter((d) => !d.car.wheelchairReady) } });
    const { quote } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
    const needs = { ...NEEDS, wheelchair: true };
    const { pickupMinutes } = await s.network.pickupFor(quote.id, needs);
    for (let i = 0; i < 10; i++) expect(await s.network.pickupFor(quote.id, needs)).toEqual({ pickupMinutes });
    await s.network.book({ pickup: PLACE('home'), dropoff: PLACE('umc'), needs, quoteId: quote.id, pickupMinutes });
    await expect(s.network.pickupFor(quote.id, needs)).rejects.toMatchObject({ code: 'price_gone' });
  });

  it('says so when no wheelchair car is around, and gives everything back', async () => {
    const s = await onboarded({ script: { drivers: CAST_DRIVERS.filter((d) => !d.car.wheelchairReady) } });
    const { id } = await book(s, { ...NEEDS, wheelchair: true });
    const took = await reach(s, id, 'cancelled');
    expect(took).toBeLessThanOrEqual(21 * SECOND);
    const ride = s.network.ride(id)!;
    expect(ride).toMatchObject({ driver: null, cancelledBy: 'clock', settlement: { how: 'cancelled', refundCents: ride.quote.totalCents, driverCents: 0 } });
    expect(ride.settlement!.at - ride.bookedAt).toBe(5 * MINUTE);
  });

  it('can be told that the next ride finds nobody, once', async () => {
    const s = await onboarded();
    s.practice!.setNextTrip('no_driver');
    const { id } = await book(s);
    await reach(s, id, 'cancelled');
    expect(s.practice!.nextTrip()).toBe('smooth');
    await rideTo(s, 'on_the_way');
  });

  it('locks after five wrong numbers; the rider cancels free', async () => {
    const s = await onboarded({ script: { typesNumber: (n) => (n === '9999' ? '9998' : '9999') } });
    const { id } = await rideTo(s, 'arrived');
    await until(() => s.network.ride(id)!.pinAttempts === 5);
    await pass(MINUTE);
    expect(s.network.ride(id)).toMatchObject({ state: 'arrived', pinAttempts: 5 });
    const over = await s.network.act(id, { type: 'cancel', by: 'rider' });
    expect(over.settlement).toMatchObject({ how: 'cancelled', driverCents: 0 });
  });

  it('starts when the driver gets the number right the second time', async () => {
    const s = await onboarded({ script: { typesNumber: (n, tries) => (tries === 0 ? 'nope' : n) } });
    const { id } = await rideTo(s, 'in_trip');
    expect(s.network.ride(id)!.pinAttempts).toBe(1);
  });

  it('cancels free before the trip starts, and not after', async () => {
    for (const state of ['searching', 'on_the_way', 'arrived'] as const) {
      const s = await onboarded();
      const { id, quote } = await rideTo(s, state);
      const over = await s.network.act(id, { type: 'cancel', by: 'rider' });
      expect(over).toMatchObject({ state: 'cancelled', cancelledBy: 'rider', settlement: { refundCents: quote.totalCents, driverCents: 0 } });
      await pass(5 * MINUTE);
      expect(stateOf(s, id)).toBe('cancelled');
      expect(s.network.activeRide('rider')).toBeNull();
      await rideTo(s, 'on_the_way');
    }
    const s = await onboarded();
    for (const state of ['in_trip', 'ended'] as const) {
      const { id } = state === 'in_trip' ? await rideTo(s, state) : s.network.myRides('rider')[0]!;
      if (state === 'ended') await reach(s, id, 'ended');
      await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'not_allowed_now' });
    }
  });

  it('refuses prices for places it cannot serve and prices it does not know', async () => {
    const s = await onboarded();
    const reno = { ...PLACE('umc'), id: 'reno', at: [-119.8, 39.5] as const };
    await expect(s.network.quote(PLACE('home'), reno, NEEDS)).rejects.toMatchObject({ code: 'outside_area' });
    await expect(s.network.quote(PLACE('home'), PLACE('home'), NEEDS)).rejects.toMatchObject({ code: 'too_close' });
    const { quote } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
    const longer = { pickup: PLACE('home'), dropoff: PLACE('sams-town'), needs: NEEDS, quoteId: quote.id, pickupMinutes: 5 };
    await expect(s.network.book(longer)).rejects.toMatchObject({ code: 'price_gone' });
  });

  it('asks the places port where rides are possible', async () => {
    const s = await onboarded();
    expect(s.places.inServiceArea(PLACE('umc').at)).toBe(true);
    s.places.inServiceArea = () => false;
    await expect(s.network.quote(PLACE('home'), PLACE('umc'), NEEDS)).rejects.toMatchObject({ code: 'outside_area' });
  });

  it('books once even if the button is tapped twice', async () => {
    const s = await onboarded();
    const { quote } = await s.network.quote(PLACE('home'), PLACE('umc'), NEEDS);
    const needs = { ...NEEDS, wheelchair: true, doorHelp: true };
    const input = { pickup: PLACE('home'), dropoff: PLACE('umc'), needs, quoteId: quote.id, ...(await s.network.pickupFor(quote.id, needs)) };
    const both = await Promise.allSettled([s.network.book(input), s.network.book(input)]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(s.network.myRides('rider')).toHaveLength(1);
  });

  it('sends a driver away who never got the number, after ten minutes', async () => {
    const s = await onboarded({ script: { typesNumber: () => 'none' } });
    const { id } = await rideTo(s, 'arrived');
    await reach(s, id, 'cancelled', 11 * MINUTE);
    const ride = s.network.ride(id)!;
    expect(ride.cancelledBy).toBe('driver');
    expect(ride.settlement!.at - ride.arrivedAt!).toBe(10 * MINUTE);
  });
});
