import { newRide, pinFromRandom, quoteFare } from '@blockassist/core';
import type { Driver, LngLat, Needs, Person, Place, RouteInfo } from '@blockassist/core';
import type { Places, Router } from '../../ports';
import { distanceMeters } from '../geo/geometry';
import { estimateRoute } from '../geo/router';
import { CAST_RIDERS } from './cast';
import type { Chance } from './chance';
import type { Entry, SavedQuote, World } from './world';

const SLOWEST_ROUTE = 9000; // real milliseconds
const NEAR = [1200, 6000] as const; // meters from a waiting car to the pickup
const TRIP = [2500, 14000] as const;

export interface Roads {
  serves(at: LngLat): boolean;
  /** Always answers, and soon: a straight estimate if the router fails or hangs. */
  between(from: LngLat, to: LngLat): Promise<RouteInfo>;
  placesAround(at: LngLat, range: readonly [number, number]): Place[];
  /** Where a waiting car comes from. */
  toPickup(pickup: LngLat): Promise<RouteInfo>;
  /** A ride some neighbor might ask for, close to this car. */
  request(car: LngLat): Promise<{ pickup: Place; dropoff: Place; approach: RouteInfo; route: RouteInfo }>;
}

export function createRoads(places: Places, router: Router, chance: Chance): Roads {
  async function between(from: LngLat, to: LngLat): Promise<RouteInfo> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SLOWEST_ROUTE); });
    const asked = Promise.resolve().then(() => router.route(from, to)).catch(() => null);
    const route = await Promise.race([asked, late]);
    clearTimeout(timer);
    return route && route.points.length >= 2 && route.meters > 0 ? route : estimateRoute(from, to);
  }

  const placesAround = (at: LngLat, [near, far]: readonly [number, number]): Place[] =>
    places.suggestions().filter((p) => {
      const away = distanceMeters(p.at, at);
      return away >= near && away <= far;
    });

  // Twice at most: a line along real streets looks better than a straight one, but nobody should wait for it.
  async function onStreets<T extends { route: RouteInfo }>(find: () => Promise<T>): Promise<T> {
    const first = await find();
    return first.route.source === 'estimate' ? find() : first;
  }

  return {
    serves: (at) => places.inServiceArea(at),
    between,
    placesAround,
    async toPickup(pickup) {
      const starts = placesAround(pickup, NEAR);
      const beside: LngLat = [pickup[0] + 0.018, pickup[1] + 0.012]; // about 2 km away, for a pickup far from everything
      const { route } = await onStreets(async () => ({ route: await between(starts.length > 0 ? chance.pick(starts).at : beside, pickup) }));
      return route;
    },
    async request(car) {
      const all = places.suggestions();
      const near = placesAround(car, [0, NEAR[1]]);
      return onStreets(async () => {
        const pickup = chance.pick(near.length > 0 ? near : all);
        const ends = placesAround(pickup.at, TRIP);
        const dropoff = chance.pick(ends.length > 0 ? ends : all.filter((p) => p.id !== pickup.id));
        const approach = await between(car, pickup.at);
        return { pickup, dropoff, approach, route: await between(pickup.at, dropoff.at) };
      });
    },
  };
}

export const minutesUntilPickup = (approach: RouteInfo): number => Math.ceil(approach.seconds / 60) + 1;

const blank = { trip: 'smooth', leg: null, invited: [], accepted: [], answers: 0, numberRead: false, file: null } as const;

function nextId(world: World, chance: Chance): string {
  world.serial += 1;
  return `ride-${world.serial}-${chance.code()}`;
}

export function bookedEntry(world: World, chance: Chance, now: number, from: SavedQuote, needs: Needs, rider: Person): Entry {
  const { pickup, dropoff, route, quote, driver, approach, pickupMinutes } = from;
  return {
    ...blank, side: 'rider', driver, approach, pickupMinutes, tasks: [], invited: [], accepted: [],
    number: pinFromRandom(chance.digits()),
    ride: newRide({ id: nextId(world, chance), pickup, dropoff, route, quote, needs, rider }, now),
  };
}

export type Request = Awaited<ReturnType<Roads['request']>>;

export function offeredEntry(world: World, chance: Chance, now: number, request: Request): Entry {
  const { needs, ...rider } = chance.pick(CAST_RIDERS);
  const { pickup, dropoff, route, approach } = request;
  const id = nextId(world, chance);
  const quote = quoteFare({ id: `price-${id}`, meters: route.meters, seconds: route.seconds });
  return {
    ...blank, side: 'driver', driver: null, approach, pickupMinutes: minutesUntilPickup(approach), tasks: [], invited: [], accepted: [],
    number: pinFromRandom(chance.digits()),
    ride: newRide({ id, pickup, dropoff, route, quote, needs, rider }, now),
  };
}

export interface CaseInput { pickup: Place; dropoff: Place; route: RouteInfo; driver: Driver; bookedAt: number }

export function caseEntry(world: World, chance: Chance, input: CaseInput): Entry {
  const { needs, ...rider } = chance.pick(CAST_RIDERS);
  const { pickup, dropoff, driver, bookedAt } = input;
  const id = nextId(world, chance);
  const quote = quoteFare({ id: `price-${id}`, meters: input.route.meters, seconds: input.route.seconds });
  const route = { ...input.route, points: [] };
  return {
    ...blank, side: 'reviewer', driver, approach: route, pickupMinutes: 7, tasks: [], invited: [], accepted: [], number: '',
    ride: newRide({ id, pickup, dropoff, route, quote, needs, rider }, bookedAt),
  };
}
