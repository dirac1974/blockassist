import assert from 'node:assert/strict';
import { moveIn } from '../lib/ways.mjs';

export default [
  {
    name: 'Addresses and rides that do not exist',
    async go(run) {
      const p = await run.person();
      for (const path of ['/ride', '/me', '/rides', '/ride/price', '/drive', '/drive/earnings', '/review', '/review/nope', '/community']) { // before the first visit is over
        await p.open(path);
        await p.at('/welcome');
        await p.heading('A ride at one fixed price.').waitFor();
      }
      await moveIn(p);
      const lost = [
        ['/ride/live/nope', 'We cannot find this ride', 'See my rides', '/rides'],
        ['/ride/done/nope', 'We cannot find this ride', 'See my rides', '/rides'],
        ['/receipt/nope', 'We cannot find this ride', 'See my rides', '/rides'],
        ['/problem/nope', 'We cannot find this ride', 'See my rides', '/rides'],
        ['/review/nope', 'This one is not open to you', 'See other reviews', '/review'],
        ['/no/such/page', 'This page does not exist', 'Go to the start page', '/ride'],
        ['/me/nowhere', 'This page does not exist', 'Go to the start page', '/ride'],
      ];
      for (const [path, says, button, leads] of lost) {
        await p.open(path);
        await p.reads(says);
        await p.inspect(`lost${path.replaceAll('/', '-')}`);
        await p.tap(button);
        await p.at(leads);
      }
      await p.open('/safety/nope'); // help does not depend on a ride
      await p.see('safety-without-a-ride', 'Are you in danger right now?');
      assert.equal(await p.control('Call 911', 'link').getAttribute('href'), 'tel:911');
      assert.equal(await p.has('Report this as a safety problem'), false);
      for (const path of ['/ride/pickup', '/ride/price', '/ui-gallery']) { // nothing chosen yet, and a page for developers only
        await p.open(path);
        await p.at('/ride');
        await p.heading('Where to?').waitFor();
      }
      await p.open('/ride/live/%F0%9F%9A%97?x=<script>');
      await p.reads('We cannot find this ride');
    },
  },
];
