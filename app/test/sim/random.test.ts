import { RULES } from '@blockassist/core';
import type { ProblemKind, Ride, VoteChoice } from '@blockassist/core';
import { describe, expect, it } from 'vitest';
import type { SimServices } from '../../src/adapters/sim';
import { NEIGHBORS } from '../../src/adapters/sim/cast';
import { RideError, SignInError } from '../../src/ports';
import { HOUR, MINUTE, PLACE, SECOND, START, memoryStorage, onboarded, open, pass, seeded, signIn, useFakeTime } from './helpers';

useFakeTime();

// More seeds for a longer look: SIM_SEEDS=60 npx vitest run test/sim/random.test.ts
const SEEDS = Number(process.env.SIM_SEEDS ?? 4);
const DAY = 24 * HOUR;
const OVER = ['settled', 'cancelled', 'safety_hold'];
const ACTIVE = ['searching', 'on_the_way', 'arrived', 'in_trip'];
const reached = new Set<string>();
const settledHow = new Set<string>();

interface Last { now: number; seen: Map<string, string>; addedCents: number }
const sum = (rides: Ride[], cents: (r: Ride) => number): number => rides.reduce((total, r) => total + cents(r), 0);

/** Computed from the rides alone, so a line that is missing, doubled or on the wrong side shows. */
function checkMoney({ money, network }: SimServices, addedCents: number): void {
  const [asRider, asDriver] = [network.myRides('rider'), network.myRides('driver')];
  const paid = sum(asRider, (r) => r.settlement?.driverCents ?? 0);
  const earned = sum(asDriver, (r) => r.settlement?.driverCents ?? 0);
  expect(money.held()).toBe(sum(asRider, (r) => (r.settlement ? 0 : r.quote.totalCents)));
  expect(money.free() + money.held()).toBe(addedCents + earned - paid);
  expect(money.free()).toBeGreaterThanOrEqual(0);
  const lines = money.lines();
  expect(lines.every((l) => Number.isInteger(l.cents) && l.cents > 0)).toBe(true);
  expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
  for (const r of asRider) {
    const of = (...kinds: string[]) => lines.filter((l) => l.rideId === r.id && kinds.includes(l.kind)).reduce((total, l) => total + l.cents, 0);
    expect([of('held'), of('returned'), of('fare_paid'), of('fare_earned')]).toEqual([r.quote.totalCents, r.settlement?.refundCents ?? 0, r.settlement?.driverCents ?? 0, 0]);
  }
}

function check(s: SimServices, last: Last): void {
  const now = s.practice!.now();
  expect(now).toBeGreaterThanOrEqual(last.now);
  last.now = now;
  for (const role of ['rider', 'driver'] as const) {
    const rides = s.network.myRides(role);
    expect(rides.filter((r) => ACTIVE.includes(r.state)).length).toBeLessThanOrEqual(1);
    for (const r of rides) {
      reached.add(r.state);
      expect(last.seen.get(r.id) ?? r.quote.totalCents.toString()).toBe(r.quote.totalCents.toString()); // the price never changes
      last.seen.set(r.id, r.quote.totalCents.toString());
      expect(r.settlement === null).toBe(!['settled', 'cancelled'].includes(r.state));
      if (r.settlement) {
        settledHow.add(r.settlement.how);
        expect(r.settlement.refundCents + r.settlement.driverCents).toBe(r.quote.totalCents);
        expect(Math.min(r.settlement.refundCents, r.settlement.driverCents)).toBeGreaterThanOrEqual(0);
      }
      if (!OVER.includes(r.state)) {
        expect(r.stateDeadlineAt).toBeGreaterThanOrEqual(now);
        expect(r.stateDeadlineAt! - now).toBeLessThanOrEqual(7 * DAY);
      }
      expect(r.held === null).toBe(r.state !== 'safety_hold');
      if (r.driver && r.needs.wheelchair) expect(r.driver.car.wheelchairReady).toBe(true);
      if (r.state === 'on_the_way' || r.state === 'in_trip') expect(s.network.driverPosition(r.id)!.at.every(Number.isFinite)).toBe(true);
    }
  }
  checkMoney(s, last.addedCents);
  const { yoursNowCents, rides } = s.driver.earnings();
  expect(yoursNowCents).toBe(rides.reduce((sum, r) => sum + (r.settlement?.driverCents ?? 0), 0));
  const cases = s.review.cases();
  expect(cases.filter((c) => !c.result).length).toBeLessThanOrEqual(RULES.panel.maxOpenSeats);
  expect(cases.filter((c) => !c.result && c.myVote === null).length).toBeLessThanOrEqual(2);
  expect(s.review.credits() % RULES.panel.reviewerCreditCents).toBe(0);
}

/** One random tap somewhere in the app. Refusals are fine; anything but a RideError is not. */
async function tap(s: SimServices, random: () => number, last: Last): Promise<void> {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const role = pick(['rider', 'driver'] as const);
  const rides = s.network.myRides(role).filter((r) => !OVER.includes(r.state));
  const ride: Ride | undefined = rides.length > 0 ? pick(rides) : undefined;
  const fare = ride?.quote.totalCents ?? 0;
  const some = Math.floor(random() * (fare + 1));
  const to = PLACE(pick(['umc', 'meadows-mall', 'sams-town', 'bellagio']));
  const needs = { wheelchair: random() < 0.2, walker: random() < 0.2, doorHelp: false, serviceAnimal: random() < 0.2 };
  const on = (go: (r: Ride) => Promise<unknown>) => (ride ? go(ride) : Promise.resolve());
  const offered = s.driver.currentOffer()?.ride.id ?? 'none';
  const taps: (() => Promise<unknown>)[] = [
    async () => { const { quote, pickupMinutes } = await s.network.quote(PLACE('home'), to, needs); return s.network.book({ pickup: PLACE('home'), dropoff: to, needs, quoteId: quote.id, pickupMinutes }); },
    async () => { const { quote, pickupMinutes } = await s.network.quote(PLACE('home'), to, needs); return s.network.book({ pickup: PLACE('home'), dropoff: to, needs, quoteId: quote.id, pickupMinutes }); },
    () => s.driver.setOnline(random() < 0.8),
    () => s.driver.acceptOffer(offered), () => s.driver.acceptOffer(offered),
    () => s.driver.declineOffer(offered),
    () => on((r) => s.network.act(r.id, { type: 'driver_arrives', by: 'driver' })), () => on((r) => s.network.act(r.id, { type: 'driver_arrives', by: 'driver' })),
    () => on((r) => s.driver.tryPin(r.id, random() < 0.7 ? s.practice!.riderSays(r.id) ?? '1' : '0')), () => on((r) => s.driver.tryPin(r.id, s.practice!.riderSays(r.id) ?? '1')),
    () => on((r) => (random() < 0.5 ? s.network.act(r.id, { type: 'end', by: role }) : Promise.resolve())),
    () => on((r) => (random() < 0.15 ? s.network.act(r.id, { type: 'cancel', by: role }) : Promise.resolve())),
    () => on((r) => s.network.act(r.id, { type: 'all_good', by: 'rider' })),
    () => on((r) => s.network.act(r.id, { type: 'report', by: role, kind: pick<ProblemKind>(['wrong_place', 'very_late', 'behaviour', 'lost_item', 'damage_or_mess', 'unsafe']), askedCents: random() < 0.2 ? null : some, statement: 'x' })),
    () => on((r) => s.network.act(r.id, { type: 'statement', by: role, text: 'y' })),
    () => on((r) => s.network.act(r.id, { type: 'offer', by: role, refundCents: some })),
    () => on((r) => s.network.act(r.id, { type: 'accept_offer', by: role, refundCents: r.problem?.offers.at(-1)?.refundCents ?? 0 })),
    () => on((r) => s.network.act(r.id, { type: 'ask_panel', by: role })),
    () => on((r) => (random() < 0.1 ? s.network.act(r.id, { type: 'safety_report', by: role }) : Promise.resolve())),
    async () => { const c = s.review.cases().find((x) => x.myVote === null && !x.result); if (c) await s.review.vote(c.id, pick<VoteChoice>([0, 2500, 5000, 7500, 10000, 'cannot_tell']), null); },
    async () => { const c = s.review.cases()[0]; if (c && random() < 0.3) await s.review.recuse(c.id); },
    async () => { if (s.money.free() < 50_00) { await s.money.add(100_00); last.addedCents += 100_00; } },
    async () => { if (random() < 0.2) { await s.signIn.signOut(); expect(s.network.myRides('rider')).toEqual([]); await signIn(s); } },
    async () => s.practice!.setSpeed(pick([1, 10, 60, 60])),
    async () => s.practice!.setNextTrip(pick(['smooth', 'short', 'late', 'no_driver'])),
    async () => { if (ride && random() < 0.5) s.practice!.skipToNextDeadline(ride.id); },
  ];
  const work = pick(taps)();
  work.catch(() => {}); // looked at below; the clock must run first, because some taps wait for a route
  await pass(1);
  await work.catch((error: unknown) => { if (!(error instanceof RideError || error instanceof SignInError)) throw error; });
}

describe('two weeks of random use', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`keeps every promise (seed ${seed})`, async () => {
      const storage = memoryStorage();
      const random = seeded(seed * 1000);
      // In the last one too few people are on the lists, so that a fixed rule has to settle some rides.
      const script = seed === SEEDS ? { pool: NEIGHBORS.slice(0, 40) } : undefined;
      let s = await onboarded({ storage, seed, script });
      const last = { now: 0, seen: new Map<string, string>(), addedCents: 100_00 };
      let taps = 0;
      for (; s.practice!.now() < START + 14 * DAY; taps++) {
        await tap(s, random, last);
        check(s, last);
        await pass(random() < 0.1 ? 5 * MINUTE : Math.floor(random() * 12 * SECOND));
        check(s, last);
        if (random() < 0.03) {
          await s.saved();
          s.stop();
          s = await open({ storage, seed: seed * 77 + taps, script });
          check(s, last);
        }
      }
      expect(taps).toBeGreaterThan(200);
      expect(s.network.myRides('rider').length + s.network.myRides('driver').length).toBeGreaterThan(20);
      // Nobody touches anything any more: every ride must come to an end by itself.
      s.practice!.setSpeed(60);
      await pass((11 * DAY) / 60); // a trip, three days, and a problem reported in the last second
      check(s, last);
      for (const role of ['rider', 'driver'] as const) {
        for (const r of s.network.myRides(role)) expect(OVER).toContain(r.state);
        expect(s.network.activeRide(role)).toBeNull();
      }
    }, 60_000);
  }

  it('really went everywhere', () => {
    expect([...reached].sort()).toEqual([...RULES.states].sort());
    expect([...settledHow].sort()).toEqual(['agreed', 'all_good', 'auto', 'cancelled', 'fallback', 'panel']);
  });
});
