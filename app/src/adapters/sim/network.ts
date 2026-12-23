import { RULES, pinMatches, quoteFare, signWordFor } from '@blockassist/core';
import type { Cents, Driver, Needs, Person, Place, Ride, Role } from '@blockassist/core';
import { RideError, type DriverDesk, type RideNetwork } from '../../ports';
import { distanceMeters } from '../geo/geometry';
import { CAST_DRIVERS, canTake, chooseDriver, myPracticeCar } from './cast';
import type { Engine } from './engine';
import { heard } from './people';
import { metersLeft, positionOf } from './travel';
import { bookedEntry, minutesUntilPickup, type Roads } from './trips';
import { RIDING, activeEntry, myId, type Entry, type SavedQuote } from './world';

const TOO_CLOSE = 200; // meters
const QUOTES_KEPT = 4;

export function meAsPerson(engine: Engine): Person {
  const world = engine.sim.world();
  const { me, entries } = world;
  const done = entries.filter((e) => !e.file && e.ride.state === 'settled');
  return {
    id: myId(world), firstName: me?.firstName ?? '', photo: null,
    ridesCompleted: done.length,
    ridesAllGood: done.filter((e) => !e.ride.problem || e.ride.problem.kind === 'lost_item').length,
  };
}

/** Neighbors' answers stay sealed, also from the two people on the ride. Afterwards only the totals are shown. */
const sealed = new WeakMap<Ride, Ride>();
export function publicRide(ride: Ride): Ride {
  const { problem } = ride;
  if (!problem?.panel) return ride;
  const known = sealed.get(ride);
  if (known) return known;
  const seats = problem.panel.seats.map((s) => ({ ...s, vote: null, reason: null }));
  const shown = { ...ride, problem: { ...problem, panel: { ...problem.panel, seats } } };
  sealed.set(ride, shown);
  return shown;
}

export function createNetwork(engine: Engine, roads: Roads): RideNetwork {
  const { sim } = engine;
  const find = (id: string): Entry | undefined => sim.world().entries.find((e) => !e.file && e.ride.id === id);
  const mustFind = (id: string): Entry => {
    const entry = find(id);
    if (!entry) throw new RideError('not_found');
    return entry;
  };

  async function findCar(pickup: Place, needs: Needs): Promise<Pick<SavedQuote, 'driver' | 'approach' | 'pickupMinutes'>> {
    const last = sim.world().entries.filter((e) => e.side === 'rider').at(-1)?.ride.driver?.id ?? null;
    const driver = chooseDriver(sim.script.drivers ?? CAST_DRIVERS, needs, last, sim.lang(), sim.chance);
    const approach = await roads.toPickup(pickup.at);
    return { driver, approach, pickupMinutes: minutesUntilPickup(approach) };
  }

  const stillFits = (driver: Driver | null, needs: Needs): boolean => {
    const found = (sim.script.drivers ?? CAST_DRIVERS).find((d) => d.id === driver?.id);
    return !!found && canTake(found, needs);
  };

  return {
    capabilities: () => ({ practice: true, safetyTeam: false, onChain: false }),

    async quote(pickup, dropoff, needs) {
      if (!roads.serves(pickup.at) || !roads.serves(dropoff.at)) throw new RideError('outside_area');
      if (distanceMeters(pickup.at, dropoff.at) < TOO_CLOSE) throw new RideError('too_close');
      const era = engine.era();
      const [route, car] = await Promise.all([roads.between(pickup.at, dropoff.at), findCar(pickup, needs)]);
      if (era !== engine.era()) throw new RideError('started_over');
      return engine.change(() => {
        const world = sim.world();
        world.serial += 1;
        const quote = quoteFare({ id: `price-${world.serial}-${sim.chance.code()}`, meters: route.meters, seconds: route.seconds });
        world.quotes = [...world.quotes, { quote, route, pickup, dropoff, ...car }].slice(-QUOTES_KEPT);
        return { quote, route, pickupMinutes: car.pickupMinutes };
      });
    },

    async book({ pickup, dropoff, needs, quoteId }) {
      const check = (): SavedQuote => {
        const world = sim.world();
        if (!world.me) throw new RideError('no_account');
        if (activeEntry(world, 'rider')) throw new RideError('already_active');
        const saved = world.quotes.find((q) => q.quote.id === quoteId);
        // A price belongs to one trip. For another trip the person must see another price first.
        if (!saved || !samePlace(saved.pickup, pickup) || !samePlace(saved.dropoff, dropoff)) throw new RideError('price_gone');
        return saved;
      };
      engine.change(() => {}); // a ride that has just ended must not block this one
      let from = check();
      const era = engine.era();
      // The needs can change after the price was made. They do not change the price, but they can change the driver.
      if (!stillFits(from.driver, needs)) from = { ...from, ...(await findCar(pickup, needs)) };
      if (era !== engine.era()) throw new RideError('started_over');
      return engine.change(() => {
        check(); // again: a second tap may have booked while a driver was being looked for
        const world = sim.world();
        const entry = bookedEntry(world, sim.chance, sim.time(), { ...from, pickup, dropoff }, needs, meAsPerson(engine));
        entry.trip = world.nextTrip;
        if (entry.trip === 'no_driver') entry.driver = null;
        world.nextTrip = 'smooth';
        world.quotes = [];
        world.entries.push(entry);
        engine.begin(entry);
        return entry.ride;
      });
    },

    async act(rideId, action) {
      return engine.change(() => {
        const entry = mustFind(rideId);
        if (action.by !== entry.side) throw new RideError('wrong_person');
        sim.perform(entry, action.type === 'end' ? { ...action, metersFromDropoff: metersLeft(entry, sim.time(), sim.chance) } : action);
        heard(sim, entry, action.type);
        return publicRide(entry.ride);
      });
    },

    async concede(rideId) {
      return engine.change(() => {
        const entry = mustFind(rideId);
        sim.perform(entry, { type: 'concede', by: entry.side as Role });
        return publicRide(entry.ride);
      });
    },

    ride: (id) => {
      const entry = find(id);
      return entry ? publicRide(entry.ride) : null;
    },
    myRides: (role) => sim.world().entries.filter((e) => e.side === role).map((e) => publicRide(e.ride)).reverse(),
    activeRide: (role) => {
      const entry = activeEntry(sim.world(), role);
      return entry ? publicRide(entry.ride) : null;
    },
    riderPin: (id) => {
      const entry = find(id);
      return entry?.side === 'rider' && entry.ride.state === 'arrived' ? entry.number : null;
    },
    driverPosition: (id) => {
      const entry = find(id);
      return entry ? positionOf(entry, engine.now()) : null;
    },
    subscribe: engine.subscribe,
  };
}

const samePlace = (a: Place, b: Place): boolean => a.at[0] === b.at[0] && a.at[1] === b.at[1];

export function createDriverDesk(engine: Engine): DriverDesk {
  const { sim } = engine;
  const desk = () => sim.world().desk;
  const mine = (): Entry[] => sim.world().entries.filter((e) => e.side === 'driver');
  const sum = (amounts: Cents[]): Cents => amounts.reduce((a, b) => a + b, 0);

  return {
    online: () => desk().online,
    async setOnline(on) {
      engine.change(() => {
        if (on && !sim.world().me) throw new RideError('no_account');
        desk().online = on;
        desk().missed = 0;
      });
    },
    currentOffer() {
      const { offer, offerEndsAt } = desk();
      if (!offer || offerEndsAt === null) return null;
      return { ride: offer.ride, pickupMeters: offer.approach.meters, pickupMinutes: offer.pickupMinutes, expiresAt: offerEndsAt };
    },
    async acceptOffer() {
      return engine.change(() => {
        const world = sim.world();
        const { offer } = world.desk;
        if (!offer) throw new RideError('offer_gone');
        if (world.nextTrip !== 'no_driver') {
          offer.trip = world.nextTrip;
          world.nextTrip = 'smooth';
        }
        world.desk.missed = 0;
        engine.dropOffer();
        world.entries.push(offer);
        sim.perform(offer, {
          type: 'driver_accepts', by: 'driver', driver: { ...meAsPerson(engine), car: myPracticeCar(sim.lang()) },
          signWord: signWordFor(offer.ride.id), promisedPickupAt: sim.time() + offer.pickupMinutes * 60_000,
        });
        return offer.ride;
      });
    },
    async declineOffer() {
      engine.change(() => {
        desk().missed = 0;
        engine.dropOffer();
      });
    },
    async tryPin(rideId, pin) {
      return engine.change(() => {
        const entry = mine().find((e) => e.ride.id === rideId);
        if (!entry) throw new RideError('not_found');
        const matches = pinMatches(pin, entry.number);
        sim.perform(entry, { type: 'pin_tried', by: 'driver', matches });
        const attemptsLeft = RULES.start.maxPinAttempts - entry.ride.pinAttempts;
        if (attemptsLeft === 0) sim.later(entry, 'give_up', 15, 25); // the rider finds another car
        return { ok: matches, attemptsLeft };
      });
    },
    lastRide() {
      const last = mine().at(-1);
      return last && !last.seen && !RIDING.includes(last.ride.state) ? publicRide(last.ride) : null;
    },
    async markSeen(rideId) {
      engine.change(() => {
        const entry = mine().find((e) => e.ride.id === rideId);
        if (!entry) throw new RideError('not_found');
        entry.seen = true;
      });
    },
    car: () => (sim.world().me ? myPracticeCar(sim.lang()) : null),
    wayToPickup(rideId) {
      const entry = mine().find((e) => e.ride.id === rideId);
      return entry?.ride.state === 'on_the_way' ? entry.approach : null;
    },
    earnings() {
      const rides = mine().map((e) => publicRide(e.ride)).reverse();
      return {
        yoursNowCents: sum(rides.map((r) => r.settlement?.driverCents ?? 0)),
        // Only what has a date. A fare with an open problem may still change, so it is in the list, not in the sum.
        arrivingCents: sum(rides.filter((r) => r.state === 'ended').map((r) => r.quote.totalCents)),
        rides,
      };
    },
  };
}