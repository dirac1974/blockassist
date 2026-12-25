import { pinFromRandom, quoteFare } from '@blockassist/core';
import type { Needs, Person, Place, Ride, Role } from '@blockassist/core';
import { RideError, type RideNetwork } from '../../ports';
import { distanceMeters } from '../geo/geometry';
import { metersLeft, positionOf } from '../sim/travel';
import type { Roads } from '../sim/trips';
import { isRiding } from '../sim/world';
import { chainRide, driveNow } from './view';
import { toBase64 } from './chain/bytes';
import { rideAddress } from './chain/programs';
import type { RideCall } from './chain/rides';
import { checkFound } from './genuine';
import type { TownEngine } from './engine';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN, type Entry, type SavedCall, type SavedQuote, type World } from './world';

const TOO_CLOSE = 200; // meters
const QUOTES_KEPT = 4;

/** A ride somebody else was asked to drive, or one this person never said yes to, is none of theirs. */
const isMine = (entry: Entry): boolean => entry.side === 'rider' || (chainRide(entry)?.acceptedAt ?? null) !== null;

export function ridesOf(engine: TownEngine, role: Role): { entry: Entry; ride: Ride }[] {
  return engine.world().entries.filter((e) => e.side === role && isMine(e))
    .flatMap((entry) => { const ride = engine.view(entry); return ride ? [{ entry, ride }] : []; })
    .sort((a, b) => b.ride.bookedAt - a.ride.bookedAt);
}

export function meAsPerson(engine: TownEngine): Person {
  const { me } = engine.world();
  const done = (['rider', 'driver'] as const).flatMap((role) => ridesOf(engine, role)).filter(({ ride }) => ride.state === 'settled');
  return {
    id: me?.id ?? '', firstName: me?.firstName ?? '', photo: null, ridesCompleted: done.length,
    ridesAllGood: done.filter(({ ride }) => !ride.problem || ride.problem.kind === 'lost_item').length,
  };
}

/** A booking that was sent and of which nobody knows yet keeps the person from booking twice. */
export function activeRide(engine: TownEngine, role: Role): Ride | null {
  return ridesOf(engine, role).find(({ ride }) => isRiding(ride))?.ride ?? null;
}

export function createNetwork(engine: TownEngine, roads: Roads, link: Finder, randomBytes: (length: number) => Uint8Array): RideNetwork {
  const { world, chance } = engine;

  function mustFind(id: string): Entry {
    const entry = engine.find(id);
    if (!entry || !isMine(entry) || !entry.account) throw new RideError('not_found');
    return entry;
  }
  const viewOf = (entry: Entry): Ride => engine.view(entry)!;
  const driven = (entry: Entry, ride: Ride) => {
    const { startedAt, acceptedAt } = ride;
    const { seconds } = startedAt === null ? entry.approach : entry.route;
    const drive = driveNow(entry) ?? { startAt: (startedAt ?? acceptedAt ?? 0) - engine.offset(), driveMs: Math.max(30, seconds) * 1000, stopShare: 1, holdShare: 0, holdMs: 0 };
    return { ride, approach: entry.approach, leg: { ...drive, done: false } };
  };

  async function findCar(pickup: Place, needs: Needs, keep: string | null): Promise<Pick<SavedQuote, 'driver' | 'person' | 'approach' | 'pickupMinutes' | 'needs'>> {
    const found = await engine.before(() => link(engine.townOf().number, pickup, needs, keep));
    if (!found) return { needs, driver: null, person: null, approach: null, pickupMinutes: 10 };
    await engine.before(async () => checkFound(found, engine.me()));
    const { driver, person, approach, pickupMinutes } = found;
    return { needs, driver, person, approach, pickupMinutes };
  }

  function priceOf(quoteId: string): SavedQuote {
    const saved = world().quotes.find((q) => q.quote.id === quoteId);
    if (!saved) throw new RideError('price_gone');
    return saved;
  }

  async function fitted(quoteId: string, needs: Needs): Promise<SavedQuote> {
    const before = priceOf(quoteId);
    if (same(before.needs, needs)) return before;
    const era = engine.era();
    const car = await findCar(before.pickup, needs, before.driver);
    if (era !== engine.era()) throw new RideError('started_over');
    return engine.change(() => {
      const next = { ...priceOf(quoteId), ...car };
      world().quotes = world().quotes.map((q) => (q.quote.id === quoteId ? next : q));
      return next;
    });
  }

  function mayBook(world: World, quoteId: string, pickup: Place, dropoff: Place): SavedQuote {
    if (!world.signedIn) throw new RideError('signed_out');
    if (!world.me) throw new RideError('no_account');
    if (world.entries.some((e) => e.side === 'rider' && !e.account && e.intent)) throw new RideError('not_known_yet');
    if (activeRide(engine, 'rider')) throw new RideError('already_active');
    const saved = priceOf(quoteId);
    if (!samePlace(saved.pickup, pickup) || !samePlace(saved.dropoff, dropoff)) throw new RideError('price_gone');
    if (world.freeCents < saved.quote.totalCents) throw new RideError('not_enough_money');
    return saved;
  }

  return {
    capabilities: () => ({ practice: true, safetyTeam: false, onChain: true }),
    neighborsCanDecide: () => world().town?.neighborsCanDecide ?? false,

    async quote(pickup, dropoff, needs) {
      if (!roads.serves(pickup.at) || !roads.serves(dropoff.at)) throw new RideError('outside_area');
      if (distanceMeters(pickup.at, dropoff.at) < TOO_CLOSE) throw new RideError('too_close');
      const era = engine.era();
      const [route, car] = await Promise.all([roads.between(pickup.at, dropoff.at), findCar(pickup, needs, null)]);
      if (era !== engine.era()) throw new RideError('started_over');
      const quote = quoteFare({ id: `price-${chance.code()}${chance.code()}`, meters: route.meters, seconds: route.seconds });
      return engine.change(() => {
        world().quotes = [...world().quotes, { quote, route, pickup, dropoff, ...car }].slice(-QUOTES_KEPT);
        return { quote, route, pickupMinutes: car.pickupMinutes };
      });
    },

    async pickupFor(quoteId, needs) {
      const { pickupMinutes } = await fitted(quoteId, needs);
      return { pickupMinutes };
    },

    async book({ pickup, dropoff, needs, quoteId, pickupMinutes }) {
      mayBook(world(), quoteId, pickup, dropoff);
      await fitted(quoteId, needs);
      const { address } = world().accounts.find((a) => a.id === world().signedIn)!;
      const id = engine.change(() => {
        const from = mayBook(world(), quoteId, pickup, dropoff); // again: a second tap may have booked meanwhile
        if (from.pickupMinutes !== pickupMinutes || !same(from.needs, needs)) throw new RideError('pickup_changed');
        const { driver, person, approach, quote, route } = from;
        if (!driver || !person || !approach) throw new RideError('no_driver');
        const rideId = randomBytes(32);
        const entry: Entry = {
          id: rideAddress(address, rideId), rideId: toBase64(rideId), side: 'rider', salt: toBase64(randomBytes(32)),
          terms: { fareCents: quote.totalCents, driver, rider: address, pickup, dropoff, meters: route.meters, seconds: route.seconds, needs, pickupMinutes },
          route, approach, quote, rider: meAsPerson(engine), driver: { ...person, id: driver },
          number: pinFromRandom(randomBytes(32)), account: null, heldCents: 0, announced: NOTHING_ANNOUNCED,
          drive: null, heard: null, heardN: 0, answeredN: 0, checked: null, wrongDigits: 0, report: null, said: [], stoppedAt: null,
          unsafeAt: null, unsafeFrom: null, endedHere: null, intent: null, tells: [], seen: false, ...NOTHING_DRAWN(),
        };
        world().entries.push(entry);
        return entry.id;
      });
      const { terms, salt, route, approach } = engine.find(id)!;
      try {
        const entry = await engine.carry(id, { call: 'book_ride' }, () => {
          if (activeRide(engine, 'rider')) throw new RideError('already_active'); // one that was given up for lost has just turned up
        }, [{ id: 'trip', tell: { what: 'trip', trip: { ride: id, terms, salt, route, approach } } }]);
        engine.change(() => {
          world().quotes = [];
          world().nextTrip = 'smooth';
        });
        return viewOf(entry);
      } catch (error) {
        engine.change(() => { world().entries = world().entries.filter((e) => e.id !== id || e.account || e.intent || e.sent); });
        throw error;
      }
    },

    async act(rideId, action) {
      const entry = mustFind(rideId);
      if (action.by !== entry.side) throw new RideError('wrong_person');
      const said = (text: string | null) => ({ en: text ?? '', es: text ?? '' });
      const note = (work: (current: Entry) => void): void => engine.change(() => work(engine.find(rideId) ?? entry));
      const may = (): void => {
        const event = action.type === 'end' ? { ...action, metersFromDropoff: null } : action;
        engine.may(event)(viewOf(entry));
      };
      may();

      if (action.type === 'safety_report') {
        note((e) => {
          if (e.unsafeAt !== null) return;
          e.unsafeFrom = viewOf(e).state;
          e.unsafeAt = engine.chainNow();
        });
        engine.endHeldTrips();
        // The app holds back by itself, whether the town hears of it or not.
        await engine.tell(entry, 'unsafe', { what: 'unsafe' }).catch(() => {});
        return viewOf(engine.find(rideId) ?? entry);
      }
      if (action.type === 'end') {
        const meters = metersLeft(driven(entry, viewOf(entry)), engine.chainNow(), chance);
        if (entry.unsafeAt !== null) {
          note((e) => { e.endedHere = engine.chainNow(); e.stoppedAt = meters; });
          return viewOf(engine.find(rideId) ?? entry);
        }
        note((e) => { e.stoppedAt = meters; });
        return viewOf(await engine.carry(rideId, { call: 'end_trip' }, engine.may({ ...action, metersFromDropoff: meters }), [{ id: 'stopped', tell: { what: 'stopped', metersFromDropoff: meters } }]));
      }
      if (action.type === 'statement') {
        await engine.before(() => engine.tell(entry, `words-${chance.code()}`, { what: 'words', text: action.text }));
        note((e) => { e.said.push({ by: e.side, at: engine.chainNow(), words: action.text.trim() ? said(action.text.trim()) : null }); });
        return viewOf(engine.find(rideId) ?? entry);
      }
      if (action.type === 'report') {
        const { kind, askedCents, statement } = action;
        const isNote = askedCents === null;
        if (askedCents === 0) throw new RideError('invalid_amount'); // the program takes no dispute about nothing
        const words = statement?.trim() || null;
        const problem = { id: `problem-${chance.code()}`, tell: { what: 'problem' as const, kind, askedCents, words } };
        const keep = (): void => note((e) => {
          e.report = { kind, by: e.side, askedCents, at: engine.chainNow() };
          e.said = [...e.said, { by: e.side, at: engine.chainNow(), words: words === null ? null : said(words) }];
        });
        if (isNote) {
          await engine.before(() => engine.tell(entry, problem.id, problem.tell));
          keep();
          return viewOf(engine.find(rideId) ?? entry);
        }
        const { report, said: saidBefore } = entry;
        keep(); // before it is sent, so that the kind of problem is known whenever the dispute shows up
        try {
          return viewOf(await engine.carry(rideId, { call: 'open_dispute', cents: askedCents }, engine.may(action), [problem]));
        } catch (error) {
          if (!(error instanceof RideError && error.code === 'not_known_yet')) note((e) => { Object.assign(e, { report, said: saidBefore }); });
          throw error;
        }
      }
      return viewOf(await engine.carry(rideId, callFor(action), engine.may(action)));
    },

    async concede(rideId) {
      const entry = mustFind(rideId);
      return viewOf(await engine.carry(rideId, { call: 'concede' }, engine.may({ type: 'concede', by: entry.side })));
    },

    ride: (id) => {
      const entry = engine.find(id);
      return entry && isMine(entry) ? engine.view(entry) : null;
    },
    myRides: (role) => ridesOf(engine, role).map(({ ride }) => ride),
    activeRide: (role) => activeRide(engine, role),
    riderPin: (id) => {
      const entry = engine.find(id);
      return entry?.number && engine.view(entry)?.state === 'arrived' ? entry.number : null;
    },
    driverPosition: (id) => {
      const entry = engine.find(id);
      const ride = entry && engine.view(entry);
      return ride ? positionOf(driven(entry, ride), engine.chainNow()) : null;
    },
    subscribe: engine.subscribe,
  };
}

export type Finder = (town: number, pickup: Place, needs: Needs, keep: string | null) => Promise<{ driver: string; person: Entry['driver']; approach: Entry['approach']; pickupMinutes: number } | null>;

type Simple = Extract<Parameters<RideNetwork['act']>[1], { type: 'driver_arrives' | 'cancel' | 'all_good' | 'offer' | 'accept_offer' | 'concede' | 'ask_panel' }>;
function callFor(action: Simple): SavedCall & RideCall {
  switch (action.type) {
    case 'driver_arrives': return { call: 'mark_arrived' };
    case 'cancel': return { call: 'cancel_ride' };
    case 'all_good': return { call: 'confirm' };
    case 'offer': return { call: 'make_offer', cents: action.refundCents };
    case 'accept_offer': return { call: 'accept_offer', cents: action.refundCents };
    case 'concede': return { call: 'concede' };
    case 'ask_panel': return { call: 'ask_panel' };
  }
}

const same = (a: Needs, b: Needs): boolean => (Object.keys(b) as (keyof Needs)[]).every((need) => a[need] === b[need]);
const samePlace = (a: Place, b: Place): boolean => a.at[0] === b.at[0] && a.at[1] === b.at[1];
