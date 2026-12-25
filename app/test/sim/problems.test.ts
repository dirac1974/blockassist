import { RULES, availableActions, panelTimes, reasonsNotListed, reasonsToMiss } from '@blockassist/core';
import type { Panel, Ride } from '@blockassist/core';
import { describe, expect, it } from 'vitest';
import type { SimServices } from '../../src/adapters/sim';
import { NEIGHBORS } from '../../src/adapters/sim/cast';
import { book, HOUR, MINUTE, SECOND, driveTo, memoryStorage, onboarded, pass, reach, rideTo, savedWorld, skipToPanel, stateOf, until, useFakeTime } from './helpers';

useFakeTime();

const report = (s: SimServices, ride: Ride, askedCents: number | null = 400, kind: 'wrong_place' | 'behaviour' = 'wrong_place') =>
  s.network.act(ride.id, { type: 'report', by: 'rider', kind, askedCents, statement: 'I had to walk.' });
const skip = (s: SimServices, ride: Ride) => s.practice!.skipToNextDeadline(ride.id);

describe('a problem with a ride', () => {
  it('has a real reason when the next ride is set to end short', async () => {
    const s = await onboarded();
    s.practice!.setNextTrip('short');
    const ride = await rideTo(s, 'ended');
    expect(ride.endedMetersFromDropoff).toBeGreaterThanOrEqual(690);
    expect(ride.endedMetersFromDropoff).toBeLessThan(900);
    expect(s.practice!.nextTrip()).toBe('smooth');
    expect((await report(s, ride)).problem?.suggestion).toMatchObject({ ruleId: 'ended_short' });
  });

  it('has a real reason when the next ride is set to be late, without a long wait', async () => {
    const s = await onboarded();
    s.practice!.setNextTrip('late');
    const { id } = await rideTo(s, 'on_the_way');
    expect(await reach(s, id, 'arrived')).toBeLessThanOrEqual(41 * SECOND);
    const ride = s.network.ride(id)!;
    expect(ride.arrivedAt! - ride.promisedPickupAt!).toBeGreaterThan(15 * MINUTE);
    await reach(s, id, 'ended');
    expect((await s.network.act(id, { type: 'report', by: 'rider', kind: 'very_late', askedCents: 300, statement: null })).problem?.suggestion).toMatchObject({ ruleId: 'very_late' });
  });

  it('ends when both agree', async () => {
    const s = await onboarded({ script: { answers: 'agree' } });
    s.practice!.setNextTrip('short');
    const ride = await rideTo(s, 'ended');
    await report(s, ride);
    expect(await until(() => s.network.ride(ride.id)!.problem!.offers.length > 0)).toBeLessThanOrEqual(17 * SECOND);
    const { problem } = s.network.ride(ride.id)!;
    expect(problem!.offers).toMatchObject([{ by: 'driver', refundCents: 400 }]);
    expect(problem!.statement.driver).toContain('corner');
    const done = await s.network.act(ride.id, { type: 'accept_offer', by: 'rider', refundCents: 400 });
    expect(done.settlement).toMatchObject({ how: 'agreed', refundCents: 400, driverCents: ride.quote.totalCents - 400 });
  });

  it('is settled by the driver saying yes to the rider\'s own offer', async () => {
    const s = await onboarded({ script: { answers: 'agree' } });
    const ride = await rideTo(s, 'ended');
    await report(s, ride, 500);
    await s.network.act(ride.id, { type: 'offer', by: 'rider', refundCents: 250 });
    await reach(s, ride.id, 'settled');
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'agreed', refundCents: 250 });
  });

  it('gets different answers from different drivers', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 80; seed++) {
      const s = await onboarded({ seed });
      const ride = await rideTo(s, 'ended');
      await report(s, ride);
      await pass(20 * SECOND);
      const [offer] = s.network.ride(ride.id)!.problem!.offers;
      if (offer) expect(offer.refundCents).toBeLessThanOrEqual(400);
      seen.add(!offer ? 'silent' : offer.refundCents === 400 ? 'yes' : 'less');
      s.stop();
    }
    expect([...seen].sort()).toEqual(['less', 'silent', 'yes']);
  });

  it('shows something new each time a wait is skipped', async () => {
    const page = (s: SimServices, id: string) => {
      const { state, problem } = s.network.ride(id)!;
      const refused = !!problem && (problem.statementAt.driver ?? 0) > (problem.offers.at(-1)?.at ?? problem.reportedAt); // words, but no amount
      return JSON.stringify([state, problem?.offers, problem?.panel?.round, problem?.panel?.phase, refused]);
    };
    let skips = 0;
    let refusals = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = await onboarded({ seed });
      const ride = await rideTo(s, 'ended');
      await report(s, ride, seed % 5 === 0 ? null : 400, seed % 2 === 0 ? 'behaviour' : 'wrong_place');
      while (s.network.ride(ride.id)!.stateDeadlineAt !== null) {
        const before = page(s, ride.id);
        skip(s, ride);
        expect(page(s, ride.id), `seed ${seed}, after ${before}`).not.toBe(before);
        skips += 1;
        if (s.network.ride(ride.id)!.state === 'agreeing' && page(s, ride.id).endsWith('true]')) refusals += 1;
        if (seed % 3 === 0 && s.network.ride(ride.id)!.state === 'agreeing') await s.network.act(ride.id, { type: 'offer', by: 'rider', refundCents: 350 });
      }
      s.stop();
    }
    expect(skips).toBeGreaterThan(100);
    expect(refusals).toBeGreaterThan(5); // it stops there, and does not run on to the neighbors
  });

  it('goes to five neighbors, and the middle answer decides', async () => {
    const votes = [0, 2500, 5000, 5000, 10000] as const;
    const storage = memoryStorage();
    const s = await onboarded({ storage, script: { answers: 'silent', neighborSaysYes: true, neighborVotes: (i) => votes[i]! } });
    const ride = await rideTo(s, 'ended');
    await report(s, ride);
    await s.network.act(ride.id, { type: 'ask_panel', by: 'rider' });
    skipToPanel(s, ride.id, 'voting');
    await s.saved();
    const { seats } = savedWorld(storage).entries.find((e) => e.ride.id === ride.id)!.ride.problem!.panel!; // no screen knows who they are
    expect(seats).toHaveLength(5);
    const people = seats.map((x) => NEIGHBORS.find((n) => n.id === x.reviewerId)!);
    for (const side of ['rider', 'driver'] as const) expect(people.filter((n) => n.roles.includes(side)).length).toBeGreaterThanOrEqual(2);
    for (const n of people) expect([reasonsNotListed(n), reasonsToMiss(n)]).toEqual([[], []]);
    let open = 0;
    await until(() => {
      const now = s.network.ride(ride.id)!;
      if (now.state !== 'panel') return true;
      open += 1;
      expect(now.problem!.panel!.seats.every((x) => x.vote === null && x.reason === null)).toBe(true);
      return false;
    });
    expect(open).toBeGreaterThan(50);
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'panel', refundBps: 5000, votes: [0, 2500, 5000, 5000, 10000] });
    expect(s.network.ride(ride.id)!.problem!.panel!.seats.every((x) => x.vote === null)).toBe(true);
  });

  it('has neighbors answer around what the facts support', async () => {
    const results: number[] = [];
    for (let seed = 1; seed <= 25; seed++) {
      const s = await onboarded({ seed, script: { answers: 'silent' } });
      s.practice!.setNextTrip('late');
      const ride = await rideTo(s, 'ended');
      await report(s, ride);
      skipToPanel(s, ride.id, 'voting');
      await reach(s, ride.id, 'settled');
      results.push(s.network.ride(ride.id)!.settlement!.refundBps!);
      s.stop();
    }
    expect(results.filter((bps) => bps === 2500).length).toBeGreaterThan(results.length / 2);
  });

  it('tells before booking that neighbors could not decide, and lets a fixed rule settle it after 7 days', async () => {
    const enough = await onboarded();
    expect(enough.network.neighborsCanDecide()).toBe(true);
    const s = await onboarded({ script: { answers: 'counter', pool: NEIGHBORS.slice(0, 40) } }); // 40 people, but not 20 of each on the lists
    expect(s.network.neighborsCanDecide()).toBe(false);
    s.practice!.setNextTrip('short');
    const ride = await rideTo(s, 'ended');
    await report(s, ride, 600);
    await until(() => s.network.ride(ride.id)!.problem!.offers.length > 0);
    const { reportedAt, offers } = s.network.ride(ride.id)!.problem!;
    await s.network.act(ride.id, { type: 'ask_panel', by: 'rider' });
    await pass(SECOND);
    expect(s.network.ride(ride.id)).toMatchObject({ state: 'panel', problem: { panel: { round: 0, phase: 'failed', phaseEndsAt: panelTimes(reportedAt).settledBy } } });
    skip(s, ride);
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'fallback', refundCents: offers[0]!.refundCents, at: panelTimes(reportedAt).settledBy });
  });

  it('draws ten others once more when nobody answers, then waits for the fixed rule', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage, script: { answers: 'silent', neighborSaysYes: true, neighborVotes: () => null } });
    const ride = await rideTo(s, 'ended');
    await report(s, ride);
    const { reportedAt } = s.network.ride(ride.id)!.problem!;
    const times = panelTimes(reportedAt);
    await s.network.act(ride.id, { type: 'ask_panel', by: 'rider' });
    const panel = () => s.network.ride(ride.id)!.problem!.panel!;
    const saved = async () => { await s.saved(); return savedWorld(storage).entries.find((e) => e.ride.id === ride.id)!; };
    expect(panel()).toMatchObject({ round: 0, phase: 'waiting', phaseEndsAt: times.firstDraw });
    expect((await saved()).invited).toEqual([]); // nobody is chosen before the draw
    skip(s, ride);
    expect(panel()).toMatchObject({ round: 0, phase: 'seating' });
    expect(new Set((await saved()).invited).size).toBe(10);
    await until(() => panel().seats.length === 5, MINUTE);
    skip(s, ride);
    expect(panel()).toMatchObject({ round: 0, phase: 'voting', phaseEndsAt: times.firstDecision });
    skip(s, ride);
    expect(panel()).toMatchObject({ round: 1, phase: 'waiting', phaseEndsAt: times.secondDraw });
    skip(s, ride);
    const second = await saved();
    expect(new Set(second.invited).size).toBe(20);
    skip(s, ride);
    expect((await saved()).claims!.length).toBe(10); // five seats of each round: they count until the ride is settled
    skip(s, ride);
    expect(panel()).toMatchObject({ round: 1, phase: 'failed', phaseEndsAt: times.settledBy });
    skip(s, ride);
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'fallback', refundCents: 0, driverCents: ride.quote.totalCents, at: times.settledBy });
  });

  it('leaves out people who already help with enough open problems, until those are settled', async () => {
    const storage = memoryStorage();
    // Everybody helps with four already and has eight that are not settled, so that nine rides reach both limits.
    const { maxOpenSeats, maxSeatsPer30Days } = RULES.panel;
    const pool = NEIGHBORS.map((n) => ({ ...n, openSeats: maxOpenSeats - 2, seatsLast30Days: maxSeatsPer30Days - 4 }));
    const s = await onboarded({ storage, script: { pool, answers: 'silent', neighborSaysYes: true, neighborVotes: () => null } });
    let most = { atOnce: 0, unsettled: 0 };
    for (let i = 0; i < 9; i++) {
      const ride = await rideTo(s, 'ended');
      await report(s, ride);
      skipToPanel(s, ride.id, 'voting');
      await s.saved();
      const open = savedWorld(storage).entries.filter((e) => e.ride.state === 'panel');
      const busiest = (counts: (round: number, now: Panel) => boolean) => {
        const held = open.flatMap((e) => (e.claims ?? []).filter((c) => counts(c.round, e.ride.problem!.panel!)).map((c) => c.id));
        return Math.max(...held.map((id) => held.filter((other) => other === id).length));
      };
      most = {
        atOnce: Math.max(most.atOnce, busiest((round, now) => now.round === round && now.phase !== 'failed')),
        unsettled: Math.max(most.unsettled, busiest(() => true)),
      };
    }
    expect(most.atOnce).toBe(2);
    expect(most.unsettled).toBeGreaterThan(2);
    expect(most.unsettled).toBeLessThanOrEqual(4);
  });

  it('goes to neighbors by itself after a day', async () => {
    const s = await onboarded({ script: { answers: 'silent' } });
    const ride = await rideTo(s, 'ended');
    const { problem } = await report(s, ride);
    skip(s, ride);
    const now = s.network.ride(ride.id)!;
    expect(now).toMatchObject({ state: 'panel', problem: { panel: { phase: 'waiting', phaseEndsAt: problem!.reportedAt + 25 * HOUR } } });
    expect(s.practice!.now()).toBe(problem!.reportedAt + 24 * HOUR);
  });

  it('stops a skip at the other side\'s answer, so nobody misses it', async () => {
    const s = await onboarded({ script: { answers: 'agree' } });
    const ride = await rideTo(s, 'ended');
    await report(s, ride);
    while (s.network.ride(ride.id)!.problem!.offers.length === 0) skip(s, ride);
    expect(s.practice!.now() - s.network.ride(ride.id)!.problem!.reportedAt).toBeLessThan(MINUTE);
    expect(stateOf(s, ride.id)).toBe('agreeing');
  });

  it('never leaves the safety hold, and does not stop the next ride', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'in_trip');
    const held = await s.network.act(id, { type: 'safety_report', by: 'rider' });
    expect(held).toMatchObject({ state: 'safety_hold', settlement: null, problem: { kind: 'unsafe', panel: null } });
    skip(s, held); // to the drop-off
    const over = s.network.ride(id)!;
    expect(over).toMatchObject({ state: 'safety_hold', settlement: null, stateDeadlineAt: null, endedBy: 'person' });
    expect(over.endedMetersFromDropoff).toBeLessThan(30);
    skip(s, held);
    s.practice!.setSpeed(60);
    await pass(12 * HOUR);
    expect(s.network.ride(id)).toEqual(over);
    s.practice!.setSpeed(1);
    expect(s.network.activeRide('rider')).toBeNull();
    const next = await rideTo(s, 'ended');
    expect(next.id).not.toBe(id);
    expect(await s.network.act(next.id, { type: 'all_good', by: 'rider' })).toMatchObject({ state: 'settled' });
    expect(s.network.ride(id)).toEqual(over);
  });

  it('lets a rider book again at once after a safety hold, unless they are still in the car', async () => {
    for (const state of ['on_the_way', 'arrived', 'ended'] as const) {
      const s = await onboarded();
      const { id } = await rideTo(s, state);
      expect(await s.network.act(id, { type: 'safety_report', by: 'rider' })).toMatchObject({ state: 'safety_hold' });
      expect(s.network.activeRide('rider')).toBeNull();
      expect((await book(s)).state).toBe('searching');
    }
    const s = await onboarded();
    const { id } = await rideTo(s, 'in_trip');
    await s.network.act(id, { type: 'safety_report', by: 'rider' });
    await expect(book(s)).rejects.toMatchObject({ code: 'already_active' });
    await until(() => !s.network.activeRide('rider'));
    expect((await book(s)).state).toBe('searching');
  });

  it('writes down when the other side answered', async () => {
    for (const cents of [400, null]) {
      const s = await onboarded();
      const ride = await rideTo(s, 'ended');
      await report(s, ride, cents);
      const reportedAt = s.network.ride(ride.id)!.problem!.reportedAt;
      await until(() => s.network.ride(ride.id)!.problem!.statement.driver);
      const { statementAt } = s.network.ride(ride.id)!.problem!;
      expect(statementAt.rider).toBe(reportedAt);
      expect(statementAt.driver).toBeGreaterThan(reportedAt);
    }
  });

  it('pays by itself 72 hours after the ride, not a second before, and calls that automatic', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    const paidAt = ride.endedAt! + 72 * HOUR;
    await pass(paidAt - SECOND - s.practice!.now());
    expect(stateOf(s, ride.id)).toBe('ended');
    expect(availableActions(s.network.ride(ride.id)!, 'rider', s.practice!.now())).toContain('report');
    await pass(SECOND);
    const { settlement } = s.network.ride(ride.id)!;
    expect(settlement).toMatchObject({ how: 'auto', refundCents: 0, driverCents: ride.quote.totalCents, at: paidAt });
  });

  it('one skip in practice mode goes to the payment, for a driver too', async () => {
    const s = await onboarded({ script: { riderAfterwards: 'silent' } }, 'driver');
    const { id, endedAt } = await driveTo(s, 'ended');
    s.practice!.skipToNextDeadline(id);
    expect(s.network.ride(id)!.settlement).toMatchObject({ how: 'auto', at: endedAt! + 72 * HOUR });
  });

  it('passes on a lost item without stopping the payment', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    await s.network.act(ride.id, { type: 'report', by: 'rider', kind: 'lost_item', askedCents: null, statement: 'My blue scarf.' });
    await until(() => s.network.ride(ride.id)!.problem!.statement.driver);
    skip(s, ride);
    expect(s.network.ride(ride.id)).toMatchObject({ state: 'settled', settlement: { how: 'auto' } });
    expect(s.account.me()).toMatchObject({ ridesCompleted: 1, ridesAllGood: 1 });
  });

  it('passes on something the rider only wants known, and still pays the driver', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    expect(await report(s, ride, null, 'behaviour')).toMatchObject({ state: 'ended', problem: { askedCents: null } });
    await until(() => s.network.ride(ride.id)!.problem!.statement.driver);
    skip(s, ride);
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'auto', refundCents: 0 });
    expect(s.account.me()).toMatchObject({ ridesCompleted: 1, ridesAllGood: 0 });
  });

  it('lets the person who drove make an offer the rider can take', async () => {
    const s = await onboarded({ script: { answers: 'agree' } }, 'driver');
    s.practice!.setNextTrip('short');
    const { id } = await driveTo(s, 'ended');
    await reach(s, id, 'agreeing');
    expect(availableActions(s.network.ride(id)!, 'driver', s.practice!.now())).toContain('accept_offer');
    await s.network.act(id, { type: 'offer', by: 'driver', refundCents: 100 });
    await reach(s, id, 'settled');
    expect(s.network.ride(id)!.settlement).toMatchObject({ how: 'agreed', refundCents: 100 });
  });

  it.each([['agreeing', 'agreeing'], ['seating', 'panel'], ['voting', 'panel']] as const)('is over at once when the rider gives in while %s', async (phase, state) => {
    let asked = 0;
    const s = await onboarded({ script: { answers: 'silent', neighborSaysYes: true, neighborVotes: () => { asked += 1; return 10000; } } });
    const ride = await rideTo(s, 'ended');
    await report(s, ride);
    if (state === 'panel') await s.network.act(ride.id, { type: 'ask_panel', by: 'rider' });
    if (phase !== 'agreeing') skipToPanel(s, ride.id, phase);
    if (phase === 'voting') await until(() => asked === 2);
    const before = s.review.community();
    expect(s.network.ride(ride.id)!.state).toBe(state);

    const over = await s.network.concede(ride.id);
    expect(over).toMatchObject({ state: 'settled', settlement: { how: 'conceded', concededBy: 'rider', refundCents: 0, driverCents: ride.quote.totalCents } });
    expect(over.settlement!.votes).toBeUndefined();
    expect(s.review.community().panels).toBe(before.panels);
    expect(s.review.community().agreedShare).toBeGreaterThan(before.agreedShare);

    const votesSoFar = asked;
    await pass(10 * MINUTE);
    skip(s, ride);
    expect(asked).toBe(votesSoFar);
    expect(s.network.ride(ride.id)).toEqual(over);
    await expect(s.network.concede(ride.id)).rejects.toMatchObject({ code: 'not_allowed_now' });
  });

  it('gives the whole fare back when the person who drove gives in', async () => {
    const s = await onboarded({ script: { answers: 'silent' } }, 'driver');
    s.practice!.setNextTrip('short');
    const { id } = await driveTo(s, 'ended');
    await reach(s, id, 'agreeing');
    const fare = s.network.ride(id)!.quote.totalCents;
    expect((await s.network.concede(id)).settlement).toMatchObject({ how: 'conceded', concededBy: 'driver', refundCents: fare, driverCents: 0 });
    expect(s.driver.earnings().yoursNowCents).toBe(0);
  });

  it('cannot give in without an open money question, or on a safety hold', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    await expect(s.network.concede(ride.id)).rejects.toMatchObject({ code: 'not_allowed_now' });
    await expect(s.network.concede('ride-none')).rejects.toMatchObject({ code: 'not_found' });
    await s.network.act(ride.id, { type: 'safety_report', by: 'rider' });
    await expect(s.network.concede(ride.id)).rejects.toMatchObject({ code: 'not_allowed_now' });
  });

  it('does not let one side speak for the other', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    await expect(s.network.act(ride.id, { type: 'report', by: 'driver', kind: 'behaviour', askedCents: null, statement: null })).rejects.toMatchObject({ code: 'wrong_person' });
    await expect(s.network.act('ride-none', { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'not_found' });
  });
});
