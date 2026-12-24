import assert from 'node:assert/strict';
import { cents } from '../lib/person.mjs';
import { bookHome, DAY, moveIn, myMoney, nextOffer, hearNumber, rideHome, type } from '../lib/ways.mjs';

const notEnough = (way) => ({
  name: `Not enough money: adding it on the price page keeps the price${way === 'phone' ? '' : `, ${way}`}`,
  async go(run) {
    const p = await run.person({ way });
    await moveIn(p);
    const toPrice = async () => {
      await p.open('/ride');
      await p.tap(/^Home/);
      await p.tap('Yes, pick me up here');
      await p.reads('This price will not change.');
    };
    for (let i = 0; i < 20; i++) { // rides until the money is gone, as it happens to people
      await toPrice();
      if (await p.has('Add practice money')) break;
      await p.tap('Book this ride');
      await p.heading('Looking for a driver').waitFor();
      while (!(await p.heading('You have arrived.').count())) await p.changes(() => p.tap('Skip ahead'));
      await p.tap('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
    }
    await p.see('price-not-enough', 'Your ride home');
    const text = await p.allText();
    const [, missing, free, price] = text.match(/You need (\$[\d.]+) more \| You can spend (\$[\d.]+) now\..*?(\$[\d.]+) \| This price will not change/) ?? assert.fail(`no missing amount in: ${text}`);
    assert.equal(cents(missing) + cents(free), cents(price), 'what is missing and what is there are not the price');
    assert.equal(await p.has('Book this ride'), false);
    const path = p.path();
    await p.tap('Add practice money');
    await p.see('price-add-money', 'Add practice money');
    await p.tap(/^Add \$/);
    await p.control('Book this ride').waitFor();
    assert.equal(p.path(), path);
    assert.ok((await p.amounts()).includes(cents(price)), 'the price changed');
    await p.release(); // a moment has to pass before the new button counts, against double taps
    await p.page.waitForTimeout(1300);
    await p.hold();
    await p.tap('Book this ride');
    await p.heading('Looking for a driver').waitFor();
    assert.equal((await myMoney(p)).held, cents(price));
  },
});

export default [
  {
    name: 'The money adds up: adding, booking, cancelling and paying',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const start = await myMoney(p);
      assert.deepEqual([start.free, start.held], [10_000, 0]);
      await p.tap('Add practice money');
      await p.see('balance-add', 'Add practice money');
      await p.tap('$50.00', 'radio');
      await p.tap('Add $50.00');
      await p.page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal((await myMoney(p)).free, 15_000);

      await p.open('/ride');
      await bookHome(p);
      const [fare] = await p.amounts();
      const booked = await myMoney(p);
      await p.see('balance-held', 'My money');
      assert.deepEqual([booked.free, booked.held], [15_000 - fare, fare]);
      await p.tap(/^Set aside for a ride/); // the line leads to the ride
      await p.at(/^\/ride\/live\//);
      await p.tap('Cancel this ride');
      await p.tap('Yes, cancel the ride');
      await p.heading('You cancelled this ride').waitFor();
      const cancelled = await myMoney(p);
      assert.deepEqual([cancelled.free, cancelled.held], [15_000, 0]);

      await p.open('/ride');
      await rideHome(p);
      const waiting = await myMoney(p);
      assert.ok(waiting.held > 0, 'the fare is not set aside any more before it is paid');
      await p.comeBackAfter(DAY + 60_000); // nobody says anything, and the driver is paid after a day
      const paid = await myMoney(p);
      assert.deepEqual([paid.free, paid.held], [15_000 - waiting.held, 0]);
      await p.see('balance-paid', 'My money');
      await p.tap(/was paid/);
      await p.heading('Receipt').waitFor();
    },
  },
  notEnough('phone'),
  notEnough('dark'),
  {
    name: 'What driving earns arrives in My money',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      const fare = await nextOffer(p);
      await p.tap('Accept this ride');
      await p.tap('Skip ahead');
      await p.tap('I’m here');
      await type(p, await hearNumber(p));
      await p.tap('Skip ahead');
      await p.tap('We have arrived');
      await p.heading('You earned').waitFor();
      const before = await myMoney(p);
      assert.equal(before.free, 10_000);
      assert.match(before.text, new RegExp(`Arriving from driving \\| See your earnings \\| \\$${(fare / 100).toFixed(2)}`));
      await p.see('balance-driver', 'My money');
      await p.comeBackAfter(DAY + 60_000);
      const after = await myMoney(p);
      assert.equal(after.free, 10_000 + fare);
      await p.tap(/^Arriving from driving/);
      await p.heading('Earnings').waitFor();
      const text = await p.allText();
      assert.ok(text.includes(`Earned so far | $${(fare / 100).toFixed(2)}`), text);
      assert.ok(text.includes(`$${(after.free / 100).toFixed(2)}`), 'Earnings and My money show different balances');
    },
  },
];
