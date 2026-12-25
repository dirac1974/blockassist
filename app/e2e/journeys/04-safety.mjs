import assert from 'node:assert/strict';
import { bookHome, DAY, forgot, hearNumber, HERE, moveIn, myMoney, nextOffer, skipTo, type, whoRides } from '../lib/ways.mjs';

/** The simulated people never report each other, so the report is written into what the phone keeps. */
const reported = (p, id, by, from) => p.page.evaluate(([mine, who, state]) => {
  const world = JSON.parse(localStorage.getItem('blockassist.practice'));
  const entry = world.entries.find((e) => e.ride.id === mine);
  const at = Date.now();
  if (state !== 'in_trip') Object.assign(entry, { tasks: [], leg: null });
  Object.assign(entry.ride, {
    state: 'safety_hold', held: { from: state, at, by: who }, ...(state === 'in_trip' ? {} : { stateDeadlineAt: null }),
    problem: {
      kind: 'unsafe', reportedBy: who, reportedAt: at, askedCents: null, statement: { rider: null, driver: null }, statementAt: { rider: null, driver: null },
      suggestion: null, offers: [], panel: null, deadlineAt: at + 604_800_000,
    },
  });
  localStorage.setItem('blockassist.practice', JSON.stringify(world));
}, [id, by, from]);

/** What somebody can read on these pages. The clock is held, so only a report can change it. */
async function everyPage(p, paths) {
  const said = {};
  for (const path of paths) {
    await p.open(path);
    await p.heading(/./).waitFor();
    await p.still();
    said[`${path} (now on ${p.path()})`] = await p.allText();
  }
  return said;
}

/** The one button about safety that everybody has on that page, always. */
const ASK = 'Report this as a safety problem';
const REASON = /was reported|has reported|reported (a|this|the|by|as)|safety (report|problem)|for safety|trained person would have/i;
/** What a report does to a fare. Beside a fare that is on hold, it is the reason. */
const EXPLAINS = /(stays|goes|is) on hold|neighbors never see|say why|guess/i;

/** Every page says that the fare is on hold, or nothing. None says that anybody reported anything, or that it is about safety. */
function noReason(pages) {
  for (const [path, text] of Object.entries(pages)) {
    const safety = path.startsWith('/safety');
    const said = safety ? text.replace(ASK, '') : text; // once: a second time would be a sentence
    assert.ok(!REASON.test(said), `${path} gives a reason: ${text}`);
    if (safety) assert.ok(!EXPLAINS.test(said), `${path} explains what a report does to the fare: ${text}`);
  }
}

/** The way there that the page about the hold offers, up to the last question. Nothing is reported. */
async function askedAgain(p, id, picture) {
  await p.open(`/safety/${id}`);
  await p.tap(ASK);
  await p.see(picture, `${ASK}?`); // it has opened: before that, the page behind it would be read
  const text = await p.allText();
  assert.ok(!EXPLAINS.test(text), `the last question explains what a report does to the fare: ${text}`);
  assert.match(text, /This cannot be undone\./, `the last question is not read: ${text}`);
  await p.tap('Do not report it');
}

export default [
  {
    name: 'Safety: call and text links, no text box, and neighbors never see a report',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await p.tab('Me');
      await p.tap(/^My people/);
      await p.tap('Add a person');
      await p.see('people-add', 'Who would you text?');
      await p.write('Name', 'Luz');
      await p.write('Cell phone number', '(702) 555-0134');
      await p.tap('Save this person');
      await p.reads('Luz');
      await p.see('people-list', 'My people');

      await p.open('/ride');
      const id = await bookHome(p);
      await skipTo(p, 'On the way home');
      await p.tap('Help');
      await p.see('help-during-ride', 'Help');
      await p.reads('Text Luz');
      await p.showsWholeMessage('Your message');
      await p.tap(/^My ride to/);
      await p.see('problem-during-ride', 'Is anyone hurt or in danger?');
      await p.tap('Yes, or I felt in danger');
      await p.see('safety', 'Are you in danger right now?');

      const link = async (name) => (await p.control(name, 'link').getAttribute('href')) ?? '';
      assert.equal(await link('Call 911'), 'tel:911');
      const sms = new URL(await link('Text family or a friend'));
      assert.equal(sms.protocol, 'sms:');
      assert.equal(sms.pathname, '7025550134', 'the text goes to another number');
      assert.equal(sms.searchParams.get('body'), 'Please call me. I may need help.');
      assert.equal(await p.page.getByRole('textbox').count(), 0, 'there is a text box on the safety page');
      for (const words of ['BlockAssist does not contact 911 for you.', 'Nobody at BlockAssist will see this or answer you.', 'a trained person would contact you']) await p.reads(words);

      await p.tap('Report this as a safety problem');
      await p.see('safety-confirm', 'Report this as a safety problem?');
      await p.tap('Yes, report it');
      await p.reads('Reported. The fare is on hold.');
      await p.reads(/is not told during the ride/);
      await p.see('safety-held', 'Are you in danger right now?');
      await p.reloadsTheSame('safety hold');
      assert.equal(await p.page.getByRole('textbox').count(), 0, 'there is a text box on the safety page');

      // The car drives on, and whoever sits in it still needs to know where it is and whose it is.
      const ride = () => p.saved().then(({ entries }) => entries.find((e) => e.ride.id === id).ride);
      const { driver } = await ride();
      const stillInTheCar = async () => {
        await p.at(`/ride/live/${id}`);
        await p.heading('On the way home').waitFor();
        await p.page.getByLabel(/^Map\. You are on the way/).filter({ visible: true }).first().waitFor();
        const text = await p.allText();
        for (const fact of ['You reported this ride', `Your driver is ${driver.firstName}`, driver.car.make, driver.car.model, driver.car.plate]) assert.ok(text.includes(fact), `after a report in the car, the page does not say "${fact}": ${text}`);
      };
      await p.tap('Go back to the ride');
      await stillInTheCar();
      await p.inspect('live-held');
      await p.open('/ride');
      await stillInTheCar();
      await skipTo(p, 'Your ride has ended');
      await p.reads('The fare is on hold');
      assert.equal(await p.has(/pay/i), false, 'the app asks to pay for a ride that is on hold');
      await p.see('done-held', 'Your ride has ended');
      await p.reloadsTheSame('on hold after the ride');
      await p.tap('Done');
      await p.reads('Your fare is on hold');
      await p.see('ride-where-to-held', 'Where to?');

      // Not now and not after every deadline there is.
      for (const wait of [0, 9 * DAY]) {
        await p.comeBackAfter(wait);
        await p.heading('Where to?').waitFor();
        const { state, problem, settlement } = await ride();
        assert.deepEqual([state, problem?.panel ?? null, settlement], ['safety_hold', null, null], 'a safety report went on to somebody');
        await p.open('/review');
        await p.heading(/fair decision|Neighbor reviews/).waitFor();
        assert.ok(!/safety|unsafe|danger/i.test(await p.allText()), 'the neighbor page mentions safety');
        await p.open(`/review/${id}`);
        await p.reads('This one is not open to you');
        await p.open('/ride');
      }
      await p.open('/rides');
      await p.reads(/The fare is on hold/);
      const { held, text } = await myMoney(p);
      assert.ok(held > 0 && text.includes(`$${(held / 100).toFixed(2)} is on hold. Nobody gets it for now.`), text);
      assert.ok(!text.includes('The driver gets'), 'My money promises the driver a fare that is on hold');
      await p.see('balance-on-hold', 'My money');
    },
  },
  {
    name: 'Safety: reported before getting in, the ride stops',
    async go(run) {
      const p = await run.person({ way: 'dark' });
      await moveIn(p);
      await bookHome(p);
      await skipTo(p, HERE);
      await p.tap('Help');
      await p.tap(/^My ride to/);
      await p.tap('Yes, or I felt in danger');
      await p.tap('Report this as a safety problem');
      await p.tap('Yes, report it');
      await p.reads('This ride is on hold for safety');
      await p.tap('I’m safe. Go back.');
      await p.heading('Where to?').waitFor();
      await p.tap(/^This ride is stopped/);
      await p.see('done-stopped', 'This ride is stopped');
      await p.reads('Do not get in the car.');
      await p.tap('Done');
      await bookHome(p); // another ride is possible at once
    },
  },
  {
    name: 'Safety: opened by its address, one tap on Done is enough',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await bookHome(p);
      await skipTo(p, HERE);
      await p.open(`/safety/${id}`);
      await p.tap('Report this as a safety problem');
      await p.tap('Yes, report it');
      await p.tap('I’m safe. Go back.');
      await p.tap(/^This ride is stopped/);
      await p.heading('This ride is stopped').waitFor();
      await p.tap('Done');
      await p.heading('Where to?').waitFor();
    },
  },
  {
    name: 'Safety: a driver learns of a report only after the ride',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      const fare = (await nextOffer(p)) / 100;
      await p.tap(/^Accept/);
      await p.tap('Skip ahead');
      await p.heading('You are at the pickup').waitFor();
      await p.tap('I’m here');
      await type(p, await hearNumber(p));
      await p.heading(/minutes? to go$/).waitFor();
      const rider = await whoRides(p);
      const { id } = rider;
      const pages = ['/drive', '/drive/earnings', '/help', `/problem/${id}`, `/safety/${id}`];
      const before = await everyPage(p, pages);
      await reported(p, id, 'rider', 'in_trip');
      assert.deepEqual(await everyPage(p, pages), before, 'a page tells the driver about the report while the rider is still in the car');
      assert.equal((await p.saved()).entries.find((e) => e.ride.id === id).ride.state, 'safety_hold', 'the report was lost');
      await p.open('/drive');
      await p.tap('Skip ahead');
      await p.heading('You are at the drop-off').waitFor();
      assert.ok(!/safety|on hold|report/i.test(await p.allText()), 'the driver sees it at the drop-off, with the rider still in the car');
      await p.tap('We have arrived');
      await p.see('drive-held', 'This fare is on hold');
      const after = await p.allText();
      for (const words of [`Nobody gets the $${fare.toFixed(2)} for now.`, 'We cannot say more here.', 'nobody looks at it']) assert.ok(after.includes(words), after);
      noReason(await everyPage(p, [...pages, '/me/balance']));
      await forgot(p, rider);
      await askedAgain(p, id, 'driver-hold-safety');
      await p.open(`/problem/${id}`);
      await p.see('driver-hold', 'This fare is on hold');
      await p.open('/drive');
      await p.tap('Stop for now');
      await p.comeBackAfter(9 * DAY);
      await p.open('/drive/earnings');
      await p.see('earnings-hold', 'Earnings');
      const earnings = await p.allText();
      assert.ok(/Earned so far \| \$0\.00/.test(earnings) && /This fare is on hold/.test(earnings), `the fare is not on hold: ${earnings}`);
    },
  },
  {
    name: 'Safety: a driver whose ride was stopped at the pickup is told to drive on, and no reason',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      await nextOffer(p);
      await p.tap(/^Accept/);
      await p.tap('Skip ahead');
      await p.heading('You are at the pickup').waitFor();
      await p.tap('I’m here');
      const rider = await whoRides(p);
      await reported(p, rider.id, 'rider', 'arrived');
      await p.open('/drive');
      await p.see('drive-stopped', 'This ride is stopped');
      await p.reads('You can drive on without your rider.');
      noReason(await everyPage(p, ['/drive', '/drive/earnings', '/me/balance', '/help', `/problem/${rider.id}`, `/safety/${rider.id}`]));
      await forgot(p, rider);
    },
  },
  {
    name: 'Safety: a rider learns that the fare is on hold when the driver reported, only after the ride, and no reason',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p);
      const id = await bookHome(p);
      await skipTo(p, 'On the way home');
      const pages = [`/ride/live/${id}`, '/ride', '/rides', '/me/balance', '/help', `/problem/${id}`, `/safety/${id}`, `/receipt/${id}`];
      const before = await everyPage(p, pages);
      await reported(p, id, 'driver', 'in_trip');
      assert.deepEqual(await everyPage(p, pages), before, 'a page tells the rider about the report while they are still in the car');
      await p.open(`/ride/live/${id}`);
      await skipTo(p, 'Your ride has ended');
      await p.see('done-held-other', 'Your ride has ended');
      await p.reads(/We cannot say more here\./);
      noReason(await everyPage(p, [`/ride/done/${id}`, ...pages]));
      await askedAgain(p, id, 'rider-hold-safety');
      await p.open(`/receipt/${id}`);
      await p.see('receipt-held-other', 'Receipt');
      await p.open(`/problem/${id}`);
      await p.see('rider-hold', 'This fare is on hold');
      await p.tap('See the receipt');
      await p.heading('Receipt').waitFor();
    },
  },
];
