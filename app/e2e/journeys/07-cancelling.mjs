import assert from 'node:assert/strict';
import { booked, bookHome, HERE, moveIn, nextRide, ON_THE_WAY, skipTo } from '../lib/ways.mjs';

async function cancel(p, shot) {
  await p.unlessItGoesOn(async () => { // like cancelRide, with a closer look at the question
    await p.tap('Cancel this ride');
    await p.see(`${shot}-question`, 'Cancel this ride?');
    await p.reads(/^It costs nothing/);
    await p.tap('Yes, cancel the ride');
  });
  await p.see(shot, 'You cancelled this ride');
  await p.reads('Nothing was charged.');
  await p.reads(/^The \$[\d.]+ we set aside is back in your money\.$/);
}

export default [
  {
    name: 'Cancelling: while searching, on the way and at the car, but not in the car',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await bookHome(p);
      await p.unlessItGoesOn(async () => {
        await p.tap('Cancel this ride');
        await p.tap('Keep my ride');
      });
      await booked(p);
      await cancel(p, 'cancelled');
      await p.reloadsTheSame('cancelled');
      await p.tap('Book this ride again');
      await p.heading('Your ride home').waitFor();
      await p.tap('Book this ride');
      await skipTo(p, ON_THE_WAY);
      await cancel(p, 'cancelled-on-the-way');
      await p.tap('Back to the start');
      await bookHome(p);
      await skipTo(p, HERE);
      await cancel(p, 'cancelled-at-the-car');
      await p.tap('Back to the start');
      await bookHome(p);
      await skipTo(p, 'On the way home');
      assert.equal(await p.has('Cancel this ride'), false, 'a ride can be cancelled on the road');
      await p.open('/rides');
      await p.see('my-rides-cancelled', 'My rides');
      assert.equal(await p.page.getByText(/Cancelled\. Nothing was charged/).count(), 3);
    },
  },
  {
    name: 'Nobody can come',
    async go(run) {
      const p = await run.person({ way: 'dark' });
      await moveIn(p);
      await nextRide(p, 'No driver is found');
      await bookHome(p);
      await p.tap('Skip ahead');
      await p.see('nobody-available', 'No driver could come');
      await p.reads('Nothing was charged.');
      await p.tap('Book this ride again');
      await p.heading('Your ride home').waitFor();
      await p.tap('Book this ride');
      await skipTo(p, ON_THE_WAY);
    },
  },
  {
    name: 'Five wrong numbers, seen by the rider',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await bookHome(p);
      await skipTo(p, HERE);
      // The simulated driver never mistypes, so the saved ride is changed: one wrong number, then five.
      const mistype = async (times) => {
        await p.page.evaluate(({ ride, n }) => {
          const world = JSON.parse(localStorage.getItem('blockassist.practice'));
          const entry = world.entries.find((e) => e.ride.id === ride);
          entry.ride.pinAttempts = n;
          entry.tasks = [];
          localStorage.setItem('blockassist.practice', JSON.stringify(world));
        }, { ride: id, n: times });
        await p.page.reload();
      };
      await mistype(1);
      await p.reads('4 tries left. Read it slowly.');
      await p.see('live-wrong-number', HERE);
      await mistype(5);
      await p.see('live-locked', 'This ride cannot start');
      await p.reads(/Do not get in/);
      assert.equal(await p.has('Skip ahead'), false);
      await p.tap('Cancel this ride');
      await p.tap('Yes, cancel the ride');
      await p.heading('You cancelled this ride').waitFor();
    },
  },
];
