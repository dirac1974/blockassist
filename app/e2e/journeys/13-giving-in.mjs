import assert from 'node:assert/strict';
import { moveIn, rideHome } from '../lib/ways.mjs';

export default [
  {
    name: 'Giving in: an offer that arrives leaves the question open and is named in it',
    async go(run) {
      for (let another = 1; ; another += 1) { // about half the drivers never make an offer; then somebody else rides, with other dice
        const p = await run.person();
        await moveIn(p, { phone: `702 555 03${String(10 + another)}` });
        await p.open('/me');
        await p.tap(/^How fast time goes/);
        await p.tap('10 times faster', 'radio');
        await p.tap('Close');
        await p.open('/ride');
        await rideHome(p);
        await p.tap('Something went wrong');
        await p.tap('No, everyone is all right');
        await p.tap('The driver was rude');
        await p.tap(/^A quarter back/, 'radio');
        await p.tap('Next');
        await p.tap('Next');
        await p.tap(/^Send to/);
        await p.heading(/^Waiting for/).waitFor();
        if (!await p.control(/^Drop this problem/).click({ timeout: 2000 }).then(() => true, () => false)) continue; // the driver said yes already
        await p.release(); // the driver answers after about a second
        const offered = await p.text(/You also lose the \$[\d.]+ that/).waitFor({ timeout: 3000 }).then(() => true, () => false);
        if (!offered) {
          assert.ok(another < 12, 'twelve drivers never made an offer');
          continue;
        }
        await p.see('problem-drop-offer', 'Drop this problem?');
        await p.tap('Keep it open');
        await p.heading(/offers \$[\d.]+ back$/).waitFor();
        return;
      }
    },
  },
  {
    name: 'Giving in: the rider drops the problem while neighbors decide',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await rideHome(p);
      const fare = (await p.amounts())[0];
      await p.tap('Something went wrong');
      await p.tap('No, everyone is all right');
      await p.tap('The driver was rude');
      await p.tap(/^A quarter back/, 'radio');
      await p.tap('Next');
      await p.tap('Next');
      await p.tap(/^Send to/);
      await p.heading(/^Waiting for/).waitFor();
      assert.ok(await p.has(/^Drop this problem/), 'a problem can be dropped before neighbors are asked');
      await p.tap('Ask the neighbors to decide');
      await p.tap('Yes, ask the neighbors');
      await p.heading('Finding five neighbors').waitFor();

      await p.tap(/^Drop this problem/);
      await p.see('problem-drop', 'Drop this problem?');
      await p.tap('Keep it open');
      await p.heading('Drop this problem?').waitFor({ state: 'hidden' });
      await p.heading('Finding five neighbors').waitFor();
      await p.tap(/^Drop this problem/);
      await p.tap('Yes, drop it');
      await p.see('problem-dropped', 'You dropped the problem');
      await p.reads('No money goes back.');
      const { state, settlement } = (await p.saved()).entries.find((e) => e.ride.id === id).ride;
      assert.deepEqual([state, settlement.how, settlement.concededBy, settlement.driverCents, settlement.refundCents], ['settled', 'conceded', 'rider', fare, 0]);
      await p.tap('See the receipt');
      await p.see('receipt-dropped', 'Receipt');
      await p.reads('You dropped the problem');
    },
  },
];
