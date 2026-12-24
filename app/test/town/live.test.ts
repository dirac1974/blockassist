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
  });
});
