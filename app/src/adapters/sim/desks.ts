import { RULES, nextDeadline } from '@blockassist/core';
import { RideError, type Account, type PracticeControls, type ReviewDesk } from '../../ports';
import { isWaiting, reviewCase } from './cases';
import { myPracticeCar } from './cast';
import { communityTotals } from './community';
import type { Engine } from './engine';
import { meAsPerson } from './network';
import { seat } from './panels';
import { freshProfile, myId, stageOf, type Entry } from './world';

const CLOSED_SHOWN = 10;
const stillSeating = (entry: Entry): boolean => entry.ride.problem?.panel?.phase === 'seating';

export function createReviewDesk(engine: Engine): ReviewDesk {
  const { sim } = engine;
  const files = (): Entry[] => sim.world().entries.filter((e) => e.file && e.file.mine !== 'gone');
  const find = (id: string): Entry => {
    const entry = files().find((e) => e.ride.id === id);
    if (!entry) throw new RideError('not_found');
    return entry;
  };

  return {
    cases() {
      const newest = files().reverse();
      const closed = newest.filter((e) => e.ride.settlement).slice(0, CLOSED_SHOWN);
      const open = newest.filter((e) => !e.ride.settlement);
      return [...open.filter(isWaiting), ...open.filter((e) => !isWaiting(e)), ...closed].map((e) => reviewCase(e, myId(sim.world()), sim.lang()));
    },
    async vote(caseId, choice, reason) {
      engine.change(() => {
        const entry = find(caseId);
        if (stillSeating(entry)) seat(sim, entry, true); // answering is what takes the seat
        sim.perform(entry, { type: 'vote', reviewerId: myId(sim.world()), choice, reason });
        entry.file!.mine = 'voted';
        sim.world().cases.creditCents += RULES.panel.reviewerCreditCents;
      });
    },
    async recuse(caseId) {
      engine.change(() => {
        const entry = find(caseId);
        if (stillSeating(entry)) seat(sim, entry, false); // the next neighbor gets the seat
        else sim.perform(entry, { type: 'recuse', reviewerId: myId(sim.world()) });
        entry.file!.mine = 'gone';
      });
    },
    credits: () => sim.world().cases.creditCents,
    community: () => communityTotals(sim.world().resolved),
  };
}

export function createAccount(engine: Engine): Account {
  const { sim } = engine;
  return {
    me() {
      const { me } = sim.world();
      if (!me) return null;
      const car = myPracticeCar(sim.lang());
      return { ...meAsPerson(engine), ...me, car: { summary: `${car.make} ${car.model}, ${car.plate}` } };
    },
    async update(patch) {
      engine.change(() => {
        const world = sim.world();
        const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
        world.me = { ...(world.me ?? freshProfile(`person-${sim.chance.code()}`)), ...given };
      });
    },
    reset: engine.reset,
    notSaved: engine.notSaved,
    subscribe: engine.subscribe,
  };
}

export function createPractice(engine: Engine): PracticeControls {
  const { sim } = engine;
  const news = (entry: Entry): string => {
    const { ride, leg, numberRead } = entry;
    const offers = ride.problem?.offers.length ?? 0;
    // While an amount is open, words alone leave the page as it was. For a note they are the answer.
    const said = ride.state === 'ended' && Object.values(ride.problem?.statement ?? {}).filter(Boolean).length;
    return [stageOf(ride), entry.side === 'driver' && leg?.done, numberRead, ride.pinAttempts, offers, said].join('|');
  };

  return {
    speed: () => sim.world().clock.speed,
    setSpeed(x) {
      engine.change(() => { sim.world().clock.speed = x; });
    },
    skipToNextDeadline(rideId) {
      const entry = sim.world().entries.find((e) => e.ride.id === rideId);
      const before = entry && news(entry);
      engine.change(() => {
        const deadline = entry ? nextDeadline(entry.ride) : null;
        if (!entry || deadline === null) return;
        const { state, arrivedAt } = entry.ride;
        const mayLeaveAt = state === 'arrived' && entry.side === 'driver' ? arrivedAt! + RULES.clocks.driverMayLeaveAfter * 1000 : 0;
        engine.jump(mayLeaveAt > sim.time() ? mayLeaveAt : deadline, () => news(entry) !== before);
      });
    },
    now: engine.now,
    nextTrip: () => sim.world().nextTrip,
    setNextTrip(x) {
      engine.change(() => { sim.world().nextTrip = x; });
    },
    riderSays(rideId) {
      const entry = sim.world().entries.find((e) => e.side === 'driver' && e.ride.id === rideId);
      return entry?.numberRead && entry.ride.state === 'arrived' ? entry.number : null;
    },
  };
}
