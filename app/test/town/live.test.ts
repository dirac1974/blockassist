import { afterEach, describe, expect, it } from 'vitest';
import { createLink } from '../../src/adapters/town/link';
import type { TownServices } from '../../src/adapters/town';
import { describeServices } from '../sim/conformance';
import { memoryStorage, signIn } from '../sim/helpers';
import { TRIP, begun, book, openPhone, reach, until } from './phone';

/** The app against the real programs. Start the town first, then: TOWN_URL=http://127.0.0.1:8230/town npx vitest run test/town/live */
const url = process.env.TOWN_URL;
const link = createLink(url ?? 'http://127.0.0.1:1/town', fetch);

const NO_SECOND_PHONE = 'the program knows nothing of a safety report, and the people of the town do not make any';
const NO_PANEL = 'neighbors come with milestone 3';

describe.skipIf(!url)('on the real programs', { timeout: 90_000 }, () => {
  describeServices('the connected app', async () => {
    const storage = memoryStorage();
    let services = await begun({ link, storage });
    services.practice!.setSpeed(60);
    await until(() => services.practice!.speed() === 60);
    return {
      services,
      trip: TRIP,
      until: (done) => until(done, 60_000),
      signIn: async (s) => {
        await signIn(s);
        await until(() => s.money.free() > 0);
      },
      async hearNumber(id) { return until(() => services.practice!.riderSays(id), 60_000); },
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
    'does not say who the reviewers are': NO_PANEL,
    'lets a neighbor answer a case once, or step aside': NO_PANEL,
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
      await report(id, 400);
      expect(await s.network.act(id, { type: 'offer', by: 'rider', refundCents: 300 })).toMatchObject({ state: 'agreeing', problem: { offers: [{ by: 'rider', refundCents: 300 }] } });
      expect(await s.network.concede(id)).toMatchObject({ state: 'settled', settlement: { how: 'conceded', concededBy: 'rider', refundCents: 0, driverCents: fare } });
    });

    it('splits by the fixed rule after seven days, because no neighbors are drawn here', async () => {
      const { id, fare } = await ended();
      const { bookedAt } = await report(id, 400);
      expect(s.network.neighborsCanDecide()).toBe(false);
      const asked = await s.network.act(id, { type: 'ask_panel', by: 'rider' });
      expect(asked).toMatchObject({ state: 'panel', problem: { panel: { phase: 'failed', seats: [] } } });
      const done = await reach(s, id, 'settled');
      expect(done.settlement!.how).toBe('fallback');
      expect(done.settlement!.refundCents + done.settlement!.driverCents).toBe(fare);
      expect(done.settlement!.at - bookedAt).toBeGreaterThanOrEqual(7 * 24 * 3600_000);
      expect(s.town.trouble()).toBeNull();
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
});
