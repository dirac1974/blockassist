import { afterEach, describe, expect, it } from 'vitest';
import { refundFor, type Ride } from '@blockassist/core';
import { createLink } from '../../src/adapters/town/link';
import type { TownServices } from '../../src/adapters/town';
import type { ReviewCase } from '../../src/ports';
import { describeServices } from '../sim/conformance';
import { memoryStorage, signIn } from '../sim/helpers';
import { TRIP, begun, book, openPhone, reach, skipUntil, until } from './phone';

/** The app against the real programs. Start the town first, then: TOWN_URL=http://127.0.0.1:8230/town npx vitest run test/town/live */
const url = process.env.TOWN_URL;
const link = createLink(url ?? 'http://127.0.0.1:1/town', fetch);

const NO_SECOND_PHONE = 'the program knows nothing of a safety report, and the people of the town do not make any';

describe.skipIf(!url)('on the real programs', { timeout: 90_000 }, () => {
  describeServices('the connected app', async () => {
    const storage = memoryStorage();
    let services = await begun({ link, storage });
    /** Fast only while something is awaited: a driver says yes after seconds, and one slow answer would take longer than that. */
    const fast = async <T>(done: () => T): Promise<NonNullable<T>> => {
      services.practice!.setSpeed(60);
      try { return await until(done, 60_000); } finally { services.practice!.setSpeed(1); }
    };
    return {
      services,
      trip: TRIP,
      until: fast,
      signIn: async (s) => {
        await signIn(s);
        await until(() => s.money.free() > 0);
      },
      async hearNumber(id) { return fast(() => services.practice!.riderSays(id)); },
      otherAsksForSafety: () => Promise.reject(new Error(NO_SECOND_PHONE)),
      async reopen() {
        await services.saved();
        services.stop();
        services = await openPhone({ link, storage });
        return services;
      },
      close: () => services.stop(),
    };
  }, {
    'does not say who asked for safety help': NO_SECOND_PHONE,
    'shows an ordinary trip while the person who reported is still in the car': NO_SECOND_PHONE,
  });

  describe('money and problems', () => {
    let s: TownServices;
    afterEach(() => { s.stop(); });

    it('pays one ride in full, to the cent', async () => {
      s = await begun({ link });
      const { id, quote: { totalCents } } = await book(s);
      expect([s.money.free(), s.money.held()]).toEqual([10_000 - totalCents, totalCents]);
      s.practice!.setSpeed(60);
      await reach(s, id, 'in_trip');
      await reach(s, id, 'ended');
      expect(await s.network.act(id, { type: 'all_good', by: 'rider' })).toMatchObject({ state: 'settled', settlement: { how: 'all_good', driverCents: totalCents } });
      expect([s.money.free(), s.money.held()]).toEqual([10_000 - totalCents, 0]);
      expect(s.money.lines().map((l) => l.kind)).toEqual(['fare_paid', 'held', 'added']);
      expect(s.town.trouble()).toBeNull();
    });

    async function ended(): Promise<{ id: string; fare: number }> {
      s = await begun({ link });
      s.practice!.setSpeed(60);
      const { id, quote } = await book(s);
      await reach(s, id, 'in_trip');
      await reach(s, id, 'ended');
      return { id, fare: quote.totalCents };
    }
    const report = (id: string, askedCents: number | null) => s.network.act(id, { type: 'report', by: 'rider', kind: 'wrong_charge', askedCents, statement: 'It cost too much' });

    it('settles by agreement: the rider takes what the driver offers', async () => {
      let { id, fare } = await ended();
      const theirs = () => s.network.ride(id)!.problem!.offers.findLast((o) => o.by === 'driver');
      const answered = () => theirs() ?? s.network.ride(id)!.settlement;
      for (let ride = 1; ; ride += 1) { // some drivers stay silent for the whole ride; then another person takes another ride
        expect(await report(id, 400)).toMatchObject({ state: 'agreeing', problem: { kind: 'wrong_charge', reportedBy: 'rider', askedCents: 400, statement: { rider: 'It cost too much' }, panel: null } });
        for (let wanted = 400; wanted > 250 && !answered(); wanted -= 50) {
          await s.network.act(id, { type: 'offer', by: 'rider', refundCents: wanted });
          await until(answered, 1500).catch(() => {});
        }
        if (answered() || ride === 6) break;
        s.stop();
        ({ id, fare } = await ended());
      }
      const early = s.network.ride(id)!.settlement;
      if (early) { // or says yes at once
        expect(early.how).toBe('agreed');
        expect(s.money.free()).toBe(10_000 - fare + early.refundCents);
        return;
      }
      const offer = theirs()!;
      await expect(s.network.act(id, { type: 'accept_offer', by: 'rider', refundCents: offer.refundCents + 1 })).rejects.toMatchObject({ code: 'offer_changed' });
      const done = await s.network.act(id, { type: 'accept_offer', by: 'rider', refundCents: offer.refundCents });
      expect(done).toMatchObject({ state: 'settled', settlement: { how: 'agreed', refundCents: offer.refundCents, driverCents: fare - offer.refundCents } });
      expect(s.money.free()).toBe(10_000 - fare + offer.refundCents);
      expect(s.money.held()).toBe(0);
    });

    it('settles when the rider gives in', async () => {
      const { id, fare } = await ended();
      s.practice!.setSpeed(1); // or the driver may take the offer before the rider gives in
      await new Promise((done) => { setTimeout(done, 300); });
      await report(id, 400);
      expect(await s.network.act(id, { type: 'offer', by: 'rider', refundCents: 300 })).toMatchObject({ state: 'agreeing', problem: { offers: [{ by: 'rider', refundCents: 300 }] } });
      expect(await s.network.concede(id)).toMatchObject({ state: 'settled', settlement: { how: 'conceded', concededBy: 'rider', refundCents: 0, driverCents: fare } });
    });

    /** Skips from one thing to the next and notes every phase on the way. */
    async function throughThePanel(id: string): Promise<{ ride: Ride; phases: string[] }> {
      const phases: string[] = [];
      for (let i = 0; i < 20; i += 1) {
        const ride = s.network.ride(id)!;
        const { round, phase } = ride.problem!.panel!;
        if (phases.at(-1) !== `${round} ${phase}`) phases.push(`${round} ${phase}`);
        if (ride.settlement) return { ride, phases };
        const before = JSON.stringify(ride);
        await skipUntil(s, id, () => JSON.stringify(s.network.ride(id)) !== before);
      }
      throw new Error(phases.join(', '));
    }

    it('lets five neighbors decide, and pays what their middle answer says', async () => {
      const { id, fare } = await ended();
      await report(id, 400);
      expect(s.network.neighborsCanDecide()).toBe(true);
      const { problem } = await s.network.act(id, { type: 'ask_panel', by: 'rider' });
      expect(problem!.panel).toEqual({ round: 0, phase: 'waiting', phaseEndsAt: problem!.reportedAt + 25 * 3600_000, seats: [] });
      const { ride: { settlement, problem: over }, phases } = await throughThePanel(id);
      expect(phases.slice(0, 2)).toEqual(['0 waiting', '0 seating']);
      expect(phases.at(-1)).toMatch(/^[01] closed$/);
      expect(settlement!.refundCents + settlement!.driverCents).toBe(fare);
      if (settlement!.how === 'panel') {
        const told = settlement!.votes!.filter((v) => v !== 'cannot_tell');
        expect(told.length).toBeGreaterThanOrEqual(3);
        expect(settlement!.refundCents).toBe(refundFor(fare, settlement!.refundBps!));
      } else expect(settlement!.at - over!.reportedAt).toBe(7 * 24 * 3600_000);
      await until(() => s.money.held() === 0);
      expect(s.money.free()).toBe(10_000 - settlement!.driverCents);
      expect(s.town.trouble()).toBeNull();
    });

    it('stops the neighbors when the rider drops the problem', async () => {
      const { id, fare } = await ended();
      await report(id, 400);
      await s.network.act(id, { type: 'ask_panel', by: 'rider' });
      s.practice!.skipToNextDeadline(id);
      await until(() => s.network.ride(id)!.problem!.panel!.phase === 'seating');
      expect(await s.network.concede(id)).toMatchObject({ settlement: { how: 'conceded', driverCents: fare }, problem: { panel: { phase: 'closed' } } });
    });

    it('keeps a lost item a note: the fare is paid as if nothing had been said', async () => {
      const { id } = await ended();
      const noted = await s.network.act(id, { type: 'report', by: 'rider', kind: 'lost_item', askedCents: null, statement: 'My hat' });
      expect(noted).toMatchObject({ state: 'ended', problem: { kind: 'lost_item', askedCents: null, statement: { rider: 'My hat' } } });
      expect(await reach(s, id, 'settled')).toMatchObject({ settlement: { how: 'auto' }, problem: { kind: 'lost_item' } });
    });

    it('gives the money back when nobody accepts, and when the rider cancels', async () => {
      s = await begun({ link });
      s.practice!.setNextTrip('no_driver');
      await until(() => s.practice!.nextTrip() === 'no_driver');
      const { id } = await book(s);
      expect(await reach(s, id, 'cancelled')).toMatchObject({ cancelledBy: 'clock', driver: null, settlement: { how: 'cancelled', driverCents: 0 } });
      expect([s.money.free(), s.money.held(), s.practice!.nextTrip()]).toEqual([10_000, 0, 'smooth']);
      const second = await book(s);
      await reach(s, second.id, 'on_the_way');
      expect(await s.network.act(second.id, { type: 'cancel', by: 'rider' })).toMatchObject({ state: 'cancelled', cancelledBy: 'rider' });
      expect(s.money.free()).toBe(10_000);
    });

    async function driven(): Promise<string> {
      s = await begun({ link }, 'driver');
      s.practice!.setSpeed(60);
      await s.driver.setOnline(true);
      const { ride } = await until(() => s.driver.currentOffer());
      const { id } = await s.driver.acceptOffer(ride.id);
      await s.network.act(id, { type: 'driver_arrives', by: 'driver' });
      expect(await s.driver.tryPin(id, await until(() => s.practice!.riderSays(id)))).toMatchObject({ ok: true });
      await s.network.act(id, { type: 'end', by: 'driver' });
      return id;
    }

    it('pays the driver, and hears of a rider who complains', async () => {
      const id = await driven();
      const over = await until(() => {
        s.practice!.skipToNextDeadline(id);
        const ride = s.network.ride(id)!;
        return ride.settlement ? ride : null;
      });
      expect(s.driver.earnings().yoursNowCents).toBe(over.settlement!.driverCents);
      expect(s.money.free()).toBe(10_000 + over.settlement!.driverCents);
      expect(s.town.trouble()).toBeNull();
    });

    it('lets the driver open a problem and give in', async () => {
      const id = await driven();
      await s.network.act(id, { type: 'report', by: 'driver', kind: 'damage_or_mess', askedCents: 200, statement: 'Mud' });
      expect(await s.network.concede(id)).toMatchObject({ settlement: { how: 'conceded', concededBy: 'driver', driverCents: 0 } });
      expect(s.money.free()).toBe(10_000);
    });
  });

  describe('the person as a neighbor', () => {
    let s: TownServices;
    afterEach(() => { s.stop(); });
    const find = (id: string) => s.review.cases().find((c) => c.id === id)!;
    const unanswered = () => s.review.cases().filter((c) => c.myVote === null && !c.result);

    /** A case to answer. If the lot has not fallen on this person yet, goes on to the next problems. */
    async function invited(): Promise<ReviewCase> {
      for (let i = 0; i < 6; i += 1) {
        const [first] = await until(() => (unanswered().length > 0 ? unanswered() : null), 3000).catch(() => []);
        if (first) return first;
        s.practice!.skipToNextDeadline(null);
      }
      throw new Error('never drawn');
    }
    async function skip(id: string): Promise<void> {
      const before = JSON.stringify(find(id));
      await skipUntil(s, id, () => JSON.stringify(find(id)) !== before);
    }

    it('says yes and answers with one tap; the phone sends, seals and opens', { timeout: 180_000 }, async () => {
      const seats = new Set<string>();
      for (let person = 0; person < 40 && !(seats.has('seated') && seats.has('not_needed')); person += 1) {
        s?.stop();
        s = await begun({ link });
        const { id, closesAt } = await invited();
        expect(closesAt - s.practice!.now()).toBeGreaterThan(11 * 3600_000);
        await s.review.vote(id, 5000, null);
        expect(find(id)).toMatchObject({ seat: 'waiting', myVote: 5000, result: null });
        const shown = ['waiting'];
        s.network.subscribe(() => { const now = find(id)?.seat; if (now && now !== shown.at(-1)) shown.push(now); });
        await skip(id);
        const { seat } = find(id);
        seats.add(seat);
        if (seat === 'not_needed') { // nothing on this page changes until the end, so one tap goes there
          s.practice!.skipToNextDeadline(id);
          await until(() => find(id).result);
        }
        for (let i = 0; i < 12 && !find(id).result; i += 1) await skip(id);
        const { result, fareCents, seat: after } = find(id);
        // No page says for a moment that they are not needed. About once in a hundred times the group of this person cannot
        // decide and another one does (groups.test.ts makes that happen); 'missed' would be a lost vote.
        expect([['waiting', seat], ['waiting', 'seated', 'group_undecided']]).toContainEqual(shown);
        expect(after).toBe(shown.at(-1));
        expect(result!.refundCents).toBeLessThanOrEqual(fareCents);
        if (after === 'seated') expect(result!.votes).toContain(5000);
        expect(s.review.credits()).toBe(100);
        expect(s.town.trouble()).toBeNull();
        expect(s.money.free()).toBe(10_000); // it costs a neighbor nothing
      }
      expect([...seats].sort()).toEqual(['not_needed', 'seated']);
    });

    it('answers a case while a ride of its own goes to neighbors: no skip passes over the answer', async () => {
      s = await begun({ link });
      const { id } = await invited();
      await s.review.vote(id, 'cannot_tell', null);
      s.practice!.setSpeed(60);
      const mine = (await book(s)).id;
      await reach(s, mine, 'in_trip');
      await reach(s, mine, 'ended');
      await s.network.act(mine, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
      if (s.network.ride(mine)!.state === 'agreeing') await s.network.act(mine, { type: 'ask_panel', by: 'rider' });
      await reach(s, mine, 'settled');
      expect(find(id).seat).not.toBe('missed');
      expect(s.town.trouble()).toBeNull();
    });
  });
});
