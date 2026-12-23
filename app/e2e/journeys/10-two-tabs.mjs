import assert from 'node:assert/strict';
import { moveIn, ON_THE_WAY, skipTo } from '../lib/ways.mjs';

export default [
  {
    name: 'Two tabs show one ride, and a ride goes by itself',
    async go(run) {
      const a = await run.person({ clock: 'running' });
      await moveIn(a);
      const b = await a.secondTab();
      await b.open('/ride');
      await b.heading('Where to?').waitFor();
      await a.tap(/^Home/);
      await a.tap('Yes, pick me up here');
      await a.tap('Book this ride');
      await a.at(/^\/ride\/live\//);
      await b.at(a.path()); // the other tab follows without being touched
      await b.tap('Cancel this ride');
      await b.tap('Yes, cancel the ride');
      await a.heading('You cancelled this ride').waitFor();

      // The next ride runs at sixty times the speed, and nobody touches either tab until it is over.
      await b.open('/me');
      await b.tap(/^How fast time goes/);
      await b.tap('60 times faster', 'radio');
      await b.tap('Close');
      await a.tap('Book this ride again');
      await a.tap('Book this ride');
      await a.at(/^\/ride\/live\//);
      await b.open('/');
      await b.at(a.path());
      await Promise.all([a, b].map((tab) => tab.heading('You have arrived.').waitFor({ timeout: 45_000 })));
      assert.equal(a.path(), b.path());
      await b.tap('All good, pay the driver');
      await a.heading('Thank you, Ana').waitFor();
      const [one, two] = [await a.saved(), await b.saved()];
      assert.deepEqual(one, two);
      assert.deepEqual(one.entries.filter((e) => e.side === 'rider').map((e) => e.ride.state), ['cancelled', 'settled']);

      await a.open('/me');
      await a.tap('Start over');
      await a.tap('Yes, erase it all');
      await a.at('/welcome');
      await b.reads('We cannot find this ride'); // gone in the other tab too, and it does not bring the old ride back
      await b.tap('Back to the start');
      await b.at('/welcome');
      assert.deepEqual((await a.saved())?.entries ?? [], []);
    },
  },
  {
    name: 'Without a connection the ride goes on',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await p.context.setOffline(true);
      await p.tap(/^Home/);
      await p.tap('Yes, pick me up here');
      await p.tap('Book this ride');
      await skipTo(p, ON_THE_WAY);
      await p.tap('Help'); // a page that was never open before
      await p.heading('Help').waitFor();
      await p.tap(/^My ride to/);
      await p.tap('Yes, or I felt in danger');
      await p.control('Call 911', 'link').waitFor();
      await p.tap('I’m safe. Go back.');
      await p.tap(/^Back$/);
      await p.tap(/^Back$/);
      await skipTo(p, 'You have arrived.');
      await p.tap('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
    },
  },
];
