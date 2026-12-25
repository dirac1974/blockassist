import assert from 'node:assert/strict';
import { cents } from '../lib/person.mjs';
import { DECIDED, moveIn, myMoney, nextRide, PAID_AFTER, rideHome } from '../lib/ways.mjs';

const WAITING = /^Waiting for/;
const OFFERS = /offers \$[\d.]+ back$/;
const AGREED = /^You and \w+ agreed$/;
const SAID_NO = / does not agree$/;
const ANSWERED = /offers \$[\d.]+ back$|^You and \w+ agreed$| does not agree$/; // with the town that also comes by itself

/** Reports a ride that ended too early and asks for what the app suggests. `closely`: looks at every page. */
async function reportShortRide(p, { closely, words = 'The driver stopped too early.' }) {
  const page = (name, heading) => (closely ? p.see(name, heading) : p.heading(heading).waitFor());
  await page('done-too-early', 'Your ride has ended.');
  const fare = (await p.amounts())[0];
  await p.tap('Something went wrong');
  await page('problem-danger', 'Is anyone hurt or in danger?');
  await p.tap('No, everyone is all right');
  await page('problem-what', 'What went wrong?');
  await p.tap('I was dropped at the wrong place');
  await page('problem-fair', 'What would be fair?');
  await p.tapUnready('Next');
  await p.reads('Choose one answer first.');
  await p.tap(/The app suggests this/, 'radio');
  await p.tap('Next');
  await page('problem-words', 'Tell it in your own words');
  await p.write(/^Your words/, words);
  await p.tap('Next');
  await page('problem-check', 'Check and send');
  await p.reads(words);
  await p.tap(/^Send to/);
  await page('problem-waiting', WAITING);
  return fare;
}

/** What the page says each side gets. */
async function shares(p) {
  const text = await p.allText();
  const after = (label) => { const hit = text.match(new RegExp(`${label} \\| (\\$[\\d.]+)`)); assert.ok(hit, `"${label}" has no amount in: ${text}`); return cents(hit[1]); };
  return { back: after('You get back'), driver: after('Driver gets') };
}

/** The receipt says the same as the result, to the cent. */
async function receiptAddsUp(p, fare, result, shot, how) {
  await p.tap('See the receipt');
  await p.see(shot, 'Receipt');
  if (result.back === 0) { // nothing to divide, so it is one sentence
    assert.equal(result.driver, fare, 'nothing came back, but the driver did not get the whole fare');
    if (how === 'fallback') { await p.reads(/^So a fixed rule settled it: \w+ got the whole fare\.$/); return; }
    await p.reads(/^No money came back to you\. \w+ got \$/);
    assert.ok((await p.allText()).includes(`got $${(fare / 100).toFixed(2)}.`), 'the receipt says another amount than the result');
    return;
  }
  const receipt = await shares(p);
  assert.deepEqual(receipt, result, 'the receipt and the result differ');
  assert.equal(receipt.back + receipt.driver, fare, 'the two parts are not the fare');
  const text = await p.allText();
  const paid = text.match(/You paid \| (\$[\d.]+)/);
  assert.ok(paid, `the receipt does not say what was paid: ${text}`);
  assert.equal(cents(paid[1]), fare - receipt.back, 'what was paid is not the fare minus what came back');
}

/** Drivers answer as they like. Whatever this one says, a person who wants to agree gets there, or tries again with the next ride. */
async function agree(p) {
  for (let ride = 1; ride <= 3; ride++) {
    await nextRide(p, 'Dropped off too early');
    await rideHome(p, 'Your ride has ended.');
    const fare = await reportShortRide(p, { closely: ride === 1 });
    await p.changes(() => p.skipUnless(ANSWERED));
    if (p.run.town) await p.page.waitForTimeout(700); // a driver may say something and agree in the same moment
    if (await p.heading(WAITING).or(p.heading(SAID_NO)).count()) { // words, but no amount yet: ask for the least there is
      if (await p.heading(SAID_NO).count()) await p.see('problem-said-no', SAID_NO);
      await p.tap('Change what I ask for');
      await p.see('problem-other-amount', 'How much back would be fair?');
      await p.page.getByRole('radio', { name: /\$/ }).filter({ hasNotText: '$0.00' }).first().click();
      await p.tap(/^Send to/);
      await p.heading('How much back would be fair?').waitFor({ state: 'hidden' });
      await p.changes(() => p.skipUnless(ANSWERED));
    }
    if (await p.heading(OFFERS).count()) {
      await p.see('problem-their-offer', OFFERS);
      await p.tap(/^Accept \$/);
      await p.see('problem-agree', /^Agree on/);
      await p.tap('Yes, agree');
      await p.heading(AGREED).waitFor();
    }
    if (await p.heading(AGREED).count()) return fare;
    await p.open('/ride'); // no answer in a day: the neighbors were asked
  }
  return assert.fail('three drivers in a row would not agree');
}

export default [
  {
    name: 'Problem: the two agree and the money adds up',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const fare = await agree(p);
      await p.see('problem-agreed', AGREED);
      const result = await shares(p);
      assert.ok(result.back > 0, 'they agreed, but nothing comes back');
      await receiptAddsUp(p, fare, result, 'receipt-agreed');
      await myMoney(p);
    },
  },
  {
    name: 'Problem: neighbors decide and the money adds up',
    async go(run) {
      const p = await run.person({ way: 'dark' });
      await moveIn(p);
      await nextRide(p, 'Dropped off too early');
      const id = await rideHome(p, 'Your ride has ended.');
      const fare = await reportShortRide(p, { closely: false });
      await p.tap('Ask the neighbors to decide');
      await p.see('problem-ask-neighbors', 'Ask five neighbors to decide?');
      await p.tap('Yes, ask the neighbors');
      await p.see('problem-finding-neighbors', 'Finding five neighbors');
      let looked = false; // once: after the next tap this page can go at any moment
      for (let i = 0; i < 8 && !(await p.heading(DECIDED).count()); i++) {
        if (!looked && await p.heading('Your neighbors are deciding').count()) {
          await p.see('problem-neighbors-deciding', 'Your neighbors are deciding');
          looked = true;
        }
        await p.changes(() => p.skipUnless(DECIDED));
      }
      await p.see('problem-decided', DECIDED);
      const result = await shares(p);
      assert.equal(result.back + result.driver, fare, 'the two parts are not the fare');
      const { settlement } = (await p.saved()).entries.find((e) => e.ride.id === id).ride;
      assert.deepEqual(result, { back: settlement.refundCents, driver: settlement.driverCents }, 'the page and the saved ride differ');
      await receiptAddsUp(p, fare, result, 'receipt-decided', settlement.how);
      const { free, held } = await myMoney(p);
      assert.deepEqual([free, held], [10_000 - result.driver, 0], 'My money does not show what the neighbors decided');
    },
  },
  {
    name: '"Just want it known" does not hold the payment',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await rideHome(p);
      const fare = (await p.amounts())[0];
      await p.tap('Something went wrong');
      await p.tap('No, everyone is all right');
      await p.tap('The car was dirty or not working well');
      await p.tap('I just want it known', 'radio');
      await p.tap('Next');
      await p.write(/^Your words/, 'The back seat was wet.');
      await p.tap('Next');
      await p.reads(/The fare does not wait: .+ is paid on [A-Z][a-z]+day at /);
      await p.tap(/^Send to/);
      await p.see('problem-note', /has your message$/);
      await p.reads(/^The fare does not wait for this\. .+ is paid on [A-Z][a-z]+day at \d+:\d\d [AP]M\.$/);
      await p.tap('Done');
      await p.heading('Where to?').waitFor();

      await p.comeBackAfter(PAID_AFTER + 60_000);
      await p.open(`/receipt/${id}`);
      await p.see('receipt-automatic', 'Receipt');
      await p.reads('Paid automatically');
      const text = await p.allText();
      assert.ok(!/You approved|on hold|came back to you/i.test(text), `the receipt says something else: ${text}`);
      const { state, settlement } = (await p.saved()).entries.find((e) => e.ride.id === id).ride;
      assert.deepEqual([state, settlement.how, settlement.driverCents, settlement.refundCents], ['settled', 'auto', fare, 0]);
    },
  },
];
