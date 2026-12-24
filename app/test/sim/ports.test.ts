import { step } from '@blockassist/core';
import { describeServices } from './conformance';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { PLACE, memoryStorage, onboarded, reload, savedWorld, signIn, open, until, useFakeTime } from './helpers';

useFakeTime();

describeServices('practice mode', async () => {
  const storage = memoryStorage();
  let services = await onboarded({ storage });
  return {
    services,
    trip: { pickup: PLACE('home'), dropoff: PLACE('umc') },
    until: (done) => until(done),
    signIn,
    async hearNumber(id) {
      await until(() => services.practice!.riderSays(id));
      return services.practice!.riderSays(id)!;
    },
    async otherAsksForSafety(id) {
      await services.saved();
      const world = savedWorld(storage);
      const { ride } = world.entries.find((e) => e.ride.id === id)!;
      const held = step(ride, { type: 'safety_report', by: 'driver' }, world.clock.at);
      if (!held.ok) throw new Error(held.error);
      services.stop();
      Object.assign(ride, held.ride);
      storage.data.set(STORAGE_KEY, JSON.stringify(world));
      services = await open({ storage, seed: 3 });
      return services;
    },
    async reopen() {
      services = await reload(services, { storage, seed: 2 }); // a phone never repeats its random numbers
      return services;
    },
    close: () => services.stop(),
  };
});
