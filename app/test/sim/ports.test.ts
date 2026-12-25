import { describeServices } from './conformance';
import { PLACE, memoryStorage, onboarded, reload, signIn, until, useFakeTime } from './helpers';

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
    async reopen() {
      services = await reload(services, { storage, seed: 2 }); // a phone never repeats its random numbers
      return services;
    },
    close: () => services.stop(),
  };
});
