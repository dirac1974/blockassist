import assert from 'node:assert/strict';
import { moveIn, rideHome } from '../lib/ways.mjs';

export default [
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
