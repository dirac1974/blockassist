import type { Lang } from '../../i18n/dictionary';
import { RideError, type DriverDesk } from '../../ports';
import { myPracticeCar } from '../sim/cast';
import { isRiding } from '../sim/world';
import type { TownEngine } from './engine';
import { meAsPerson, ridesOf } from './network';
import { chainRide, triesLeft } from './view';
import { choose, endRequest, type Entry, type World } from './world';

/** How long to wait for the rider's phone after the digits were typed. */
const DIGITS_TRIES = 60;

export function createDriverDesk(engine: TownEngine, link: DeskLink, language: () => Lang, pause: (ms: number) => Promise<void>): DriverDesk {
  const { world } = engine;
  const mine = () => ridesOf(engine, 'driver');
  const sum = (amounts: number[]): number => amounts.reduce((a, b) => a + b, 0);
  const asked = (rideId: string): Entry => {
    const { request } = world();
    if (request?.id !== rideId || !offer()) throw new RideError('offer_gone');
    return request;
  };

  function offer(): ReturnType<DriverDesk['currentOffer']> {
    const { request, desk } = world();
    const ride = desk.online && request ? engine.view(request) : null;
    if (!ride || !request || ride.state !== 'searching' || engine.now() >= ride.stateDeadlineAt!) return null;
    return { ride, pickupMeters: request.approach.meters, pickupMinutes: request.terms.pickupMinutes, expiresAt: ride.stateDeadlineAt! };
  }

  return {
    online: () => world().desk.online,
    async setOnline(on) {
      if (on && !world().signedIn) throw new RideError('signed_out');
      if (on && !world().me) throw new RideError('no_account');
      await engine.before(() => link.online(engine.townOf().number, on, world().desk.at));
      engine.change(() => {
        choose(world(), 'desk', { ...world().desk, online: on }, engine.realNow());
        if (!on) endRequest(world());
      });
    },
    currentOffer: offer,
    async acceptOffer(rideId) {
      const request = asked(rideId);
      engine.change(() => {
        const [en, es] = [myPracticeCar('en'), myPracticeCar('es')];
        const driver = { ...meAsPerson(engine), car: { ...en, colorName: { en: en.colorName, es: es.colorName } } };
        if (!engine.find(rideId)) world().entries.push({ ...request, driver });
      });
      const entry = await engine.carry(rideId, { call: 'accept_ride' }, (ride) => {
        if (ride.state !== 'searching') throw new RideError('offer_gone');
      });
      engine.change(() => choose(world(), 'nextTrip', 'smooth', engine.realNow())); // the offer goes by itself now that the chain has the yes: see forgetRiders
      return engine.view(entry)!;
    },
    async declineOffer(rideId) {
      asked(rideId);
      await engine.before(() => link.decline(engine.townOf().number, rideId));
      engine.change(() => endRequest(world(), rideId));
    },
    async tryPin(rideId, pin) {
      const entry = engine.find(rideId);
      if (entry?.side !== 'driver') throw new RideError('not_found');
      engine.may({ type: 'pin_tried', by: 'driver', matches: false })(engine.view(entry)!);
      const before = entry.checked?.n ?? 0;
      const digits = pin.replace(/[\s-]/g, '');
      await engine.before(() => engine.tell(entry, `typed-${engine.chance.code()}`, { what: 'digits', digits }));
      for (let round = 0; round < DIGITS_TRIES; round += 1) { // the rider's phone compares, and signs the start if they are right
        const current = engine.find(rideId);
        const attemptsLeft = triesLeft(current ?? entry);
        if (current && chainRide(current)?.startedAt) return { ok: true, attemptsLeft };
        if (current?.checked && current.checked.n > before && !current.checked.right) return { ok: false, attemptsLeft };
        await pause(100);
        if (round % 10 === 9) await engine.refresh([rideId]).catch(() => {});
      }
      throw new RideError('not_known_yet');
    },
    lastRide() {
      const [last] = mine();
      return last && !last.entry.seen && !isRiding(last.ride) ? last.ride : null;
    },
    async markSeen(rideId) {
      engine.change(() => {
        const entry = engine.find(rideId);
        if (entry?.side !== 'driver') throw new RideError('not_found');
        entry.seen = true;
      });
    },
    car: () => (world().me ? myPracticeCar(language()) : null),
    wayToPickup(rideId) {
      const found = mine().find(({ ride }) => ride.id === rideId);
      return found?.ride.state === 'on_the_way' ? found.entry.approach : null;
    },
    earnings() {
      const rides = mine().map(({ ride }) => ride);
      return {
        yoursNowCents: sum(rides.map((r) => r.settlement?.driverCents ?? 0)),
        arrivingCents: sum(rides.filter((r) => r.state === 'ended').map((r) => r.quote.totalCents)),
        rides,
      };
    },
  };
}

export interface DeskLink { online(town: number, on: boolean, at: World['desk']['at']): Promise<null>; decline(town: number, ride: string): Promise<null> }
