import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wentOn } from '../lib/town.mjs';
import { bookHome, DAY, everyPage, forgot, hearNumber, HERE, moveIn, myMoney, nextOffer, PAID_AFTER, skipTo, type, whoRides } from '../lib/ways.mjs';

const KEEP = 'Keep a note on this phone';
const KEPT = 'The note is on this phone';
const NOTES = 'Notes on this phone';
const RIDER_PAGES = (id) => [`/ride/live/${id}`, `/ride/done/${id}`, '/ride', '/rides', '/me', '/me/balance', '/help', `/problem/${id}`, `/safety/${id}`, `/receipt/${id}`, '/review'];
const DRIVER_PAGES = (id) => ['/drive', '/drive/earnings', '/me', '/me/balance', '/help', `/problem/${id}`, `/safety/${id}`, '/review'];

/** Lets the app finish what it does by itself after it has been opened, so that what it sends next is about the next tap. */
async function quiet(p) {
  for (let calls = ['first']; calls.length > 0;) calls = await toldDuring(p, () => new Promise((done) => { setTimeout(done, 1500); }));
}
/** What the app says to the town meanwhile. Asking for news is not about anything. */
async function toldDuring(p, act) {
  const calls = [];
  const listen = (request) => { if (request.url().endsWith('/town')) calls.push(JSON.parse(request.postData() ?? '{}').call); };
  p.page.on('request', listen);
  await act();
  p.page.off('request', listen);
  return calls.filter((call) => call !== 'news');
}
const rideIn = async (p, id) => (await p.saved()).entries.find((e) => e.ride.id === id).ride;
/** The app is closed first, by opening a file that is not a page of it: while it runs, it may save its own copy over this one. */
async function whileClosed(p, change, about) {
  await p.open('/metadata.json');
  return p.page.evaluate(change, about);
}
/** From any page about a ride: Help, the ride, and that somebody felt in danger. */
async function toSafety(p) {
  await p.tap('Help');
  await p.tap(/^My ride to/);
  await p.tap('Yes, or I felt in danger');
  await p.heading('Are you in danger right now?').waitFor();
}
async function keepNote(p, id) {
  await p.open(`/safety/${id}`);
  await p.tap(KEEP);
  await p.reads(KEPT);
}

export default [
  {
    name: 'Safety: call and text links, no text box, and a note that stays on this phone',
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
      const { driver: { firstName, car: saved } } = await rideIn(p, id);
      const color = saved.colorName.en ?? saved.colorName; // the town says it in both languages
      const car = `${color.toLowerCase()} ${saved.make} ${saved.model}, plate ${saved.plate}`;
      // Before the tap: what a note does not do, with the name and the time, and what does stop the payment and who sees that.
      const plain = [`A note does not stop the payment. ${firstName} is paid 3 days after the ride ends`, 'unless you ask for money back', `${firstName} will see that, and will probably know it was you.`];
      for (const words of ['BlockAssist does not contact 911 for you.', 'Nobody at BlockAssist will see this or answer you.', `Tell them: ${car}`, 'Nobody reads it', ...plain]) await p.reads(words);

      await p.tap(KEEP);
      await p.reads(KEPT);
      const after = await p.allText();
      for (const words of plain) assert.ok(after.includes(words), `not said again after the tap: ${words}: ${after}`);
      await p.see('safety-kept', 'Are you in danger right now?');
      await p.tap('I’m safe. Go back.');
      await p.heading('Is anyone hurt or in danger?').waitFor();

      // "Ended" does not mean "out of the car": 911 and the car are one tap away, also after the payment.
      await p.open(`/ride/live/${id}`);
      await skipTo(p, 'You have arrived.');
      const facts = `Tell them: ${car}, driver ${firstName}. The ride was to`;
      const helps = async (picture) => {
        await p.tap('Help');
        await p.see(picture, 'Help');
        await p.reads(facts);
        await p.reads('If you are still in the car, you can ask your driver to stop and let you out.');
        assert.ok(await p.has('Call 911'));
        assert.match(await p.page.getByLabel('Your message', { exact: true }).inputValue(), new RegExp(`The app says that my ride to .* has ended\\..*${saved.plate}`));
      };
      await helps('help-after-ride');
      await p.tap(/^My ride to/);
      await p.tap('Yes, or I felt in danger');
      await p.reads(facts);
      await p.reads(new RegExp(`${firstName} is paid (on|tomorrow|today) ?.* unless you ask for money back`));
      await p.see('safety-after-ride', 'Are you in danger right now?');
      await p.tap(/^Ask for money back/);
      await p.heading('Is anyone hurt or in danger?').waitFor();
      await p.open(`/ride/done/${id}`);
      await p.tap('All good, pay the driver');
      await p.heading(/^Thank you/).waitFor();
      await p.open('/ride');
      await helps('help-after-payment');

      // The only place where a note is, and out of it with two taps.
      await p.tap(NOTES);
      await p.see('notes', NOTES);
      const note = await p.allText();
      for (const fact of [`${color} ${saved.make} ${saved.model}`, saved.plate, firstName, 'Whoever can open this app on this phone can read them.']) assert.ok(note.includes(fact), `the note does not say "${fact}": ${note}`);
      await p.reloadsTheSame('the note');
      await p.tap('Delete this note');
      await p.see('notes-delete', 'Delete this note?');
      await p.tap('Keep it');
      await p.page.getByRole('dialog').waitFor({ state: 'detached' });
      await p.tap('Delete this note');
      await p.heading('Delete this note?').waitFor();
      await p.page.getByRole('dialog').getByRole('button', { name: 'Delete this note', exact: true }).click();
      await p.see('notes-none', NOTES);
      await p.reads('There are no notes');
      await p.reloadsTheSame('no note');
    },
  },
  {
    name: 'Safety: before getting in, the ordinary Cancel is offered, and the choice is left to the person',
    async go(run) {
      const p = await run.person({ way: 'dark' });
      await moveIn(p);
      const id = await bookHome(p);
      await skipTo(p, HERE);
      await toSafety(p);
      const { driver: { firstName } } = await rideIn(p, id);
      await p.reads('You do not have to get in');
      await p.reads(`If you cancel, ${firstName} sees that at once. You pay nothing.`);
      await p.see('safety-before-ride', 'Are you in danger right now?');
      await p.tap(KEEP);
      await p.reads(KEPT);
      assert.equal((await rideIn(p, id)).state, 'arrived', 'the note stopped the ride');
      await p.tap('Cancel this ride');
      await p.see('safety-cancel', 'Cancel this ride?');
      await p.tap('Do not cancel');
      await p.page.getByRole('dialog').waitFor({ state: 'detached' });
      await p.tap('Cancel this ride');
      await p.heading('Cancel this ride?').waitFor();
      await p.page.getByRole('dialog').getByRole('button', { name: 'Cancel this ride', exact: true }).click();
      await p.reads('The ride is cancelled');
      await p.see('safety-cancelled', 'Are you in danger right now?');
      const { state, settlement } = await rideIn(p, id);
      assert.deepEqual([state, settlement?.driverCents], ['cancelled', 0]);
      assert.ok(await p.has('Call 911'));
      await p.tap('I’m safe. Go back.');
      await p.heading('Where to?').waitFor();
      await bookHome(p); // another ride is possible at once
    },
  },
  {
    name: 'Safety: whoever comes back to the page finds nothing about a note, and its tab says Help',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await bookHome(p);
      await skipTo(p, 'You have arrived.');
      const danger = 'Are you in danger right now?';
      const clean = async (after) => {
        await p.heading(danger).waitFor();
        await p.control(KEEP).waitFor();
        assert.ok(!(await p.allText()).includes(KEPT), `${after}, the page still says that there is a note`);
      };
      await toSafety(p);
      await p.page.waitForFunction(() => document.title.startsWith('Help'));

      await p.tap(KEEP);
      await p.reads(KEPT);
      await p.tap(NOTES);
      await p.tap('Delete this note');
      await p.heading('Delete this note?').waitFor();
      await p.page.getByRole('dialog').getByRole('button', { name: 'Delete this note', exact: true }).click();
      await p.reads('There are no notes');
      await p.tap(/^Back$/);
      await clean('with the note deleted');

      await p.tap(KEEP);
      await p.reads(KEPT);
      await p.tap(/^Ask for money back/);
      await p.heading('Is anyone hurt or in danger?').waitFor();
      await p.page.goBack();
      await clean('after another page');

      // Another tab deletes it, and nobody touches this one.
      await p.tap(KEEP);
      await p.reads(KEPT);
      const other = await p.secondTab();
      await other.open('/safety/notes');
      for (let left = 2; left > 0; left -= 1) {
        await other.control('Delete this note').first().click();
        await other.heading('Delete this note?').waitFor();
        await other.page.getByRole('dialog').getByRole('button', { name: 'Delete this note', exact: true }).click();
        await other.page.getByRole('dialog').waitFor({ state: 'detached' });
        await clean('with the note deleted in another tab'); // the newest goes first, and the older one is still there
      }
      await other.reads('There are no notes');
      await other.page.close();
      if (p.run.town) return;

      // After the whole fare went back, nobody was paid.
      await whileClosed(p, (mine) => {
        const world = JSON.parse(localStorage.getItem('blockassist.practice'));
        const { ride } = world.entries.find((e) => e.ride.id === mine);
        const { totalCents } = ride.quote;
        Object.assign(ride, { state: 'settled', stateDeadlineAt: null, settlement: { how: 'agreed', refundBps: 10_000, refundCents: totalCents, driverCents: 0, at: ride.endedAt } });
        world.money.push({ id: 'back', at: ride.endedAt, kind: 'returned', cents: totalCents, rideId: mine });
        localStorage.setItem('blockassist.practice', JSON.stringify(world));
      }, id);
      await p.open(`/safety/${id}`);
      await p.reads('The money for this ride is settled. A note does not change that.');
      assert.ok(!/\bpaid\b/.test(await p.allText()), 'it says that somebody was paid');
    },
  },
  {
    name: 'Safety: a driver’s note is about their own car, and holds nothing about the rider',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      await nextOffer(p);
      await p.tap(/^Accept/);
      await p.tap('Skip ahead');
      await p.heading('You are at the pickup').waitFor();
      await p.tap('I’m here');
      await p.heading(/^Show \w+ this word$/).waitFor();
      const { id } = await whoRides(p);
      await p.open(`/safety/${id}`);
      await p.reads('You do not have to take this ride');
      await p.reads(/You can drive away now\. The app lets you cancel from .* on/);
      await p.see('driver-safety-pickup', 'Are you in danger right now?');
      await p.open('/drive');
      await type(p, await hearNumber(p));
      await p.heading(/minutes? to go$/).waitFor();
      const rider = await whoRides(p);
      await p.open(`/safety/${id}`);
      for (const words of ['A note does not change your pay.', 'You can stop where other people are and end the ride there.', 'It does not say who your rider is or where they are going']) await p.reads(words);
      await p.see('driver-safety', 'Are you in danger right now?');
      await p.tap(KEEP);
      await p.reads(KEPT);
      await p.see('driver-safety-kept', 'Are you in danger right now?');
      await p.open('/drive');
      await p.tap('Skip ahead');
      await p.heading('You are at the drop-off').waitFor();
      await p.tap('We have arrived');
      await p.heading('You earned').waitFor();
      await forgot(p, rider);
      await p.open('/safety/notes');
      await p.see('driver-notes', NOTES);
      const note = await p.allText();
      for (const words of ['My car', 'Plate', 'Pickup area', 'Who your rider was and where they went is not here.']) assert.ok(note.includes(words), note);
      for (const secret of [rider.name, ...rider.places]) assert.ok(!note.includes(secret), `the note says ${secret}: ${note}`);
      await p.comeBackAfter(PAID_AFTER + 3_600_000);
      await p.open('/drive/earnings');
      await p.heading('Earnings').waitFor();
      assert.ok(!/Earned so far \| \$0\.00/.test(await p.allText()), 'the driver was not paid as usual');
    },
  },
  {
    name: 'Safety: with a note and without one, every page is the same, of either person',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p);
      const id = await bookHome(p);
      const { town } = p.run;
      const key = town ? 'blockassist-town.world' : 'blockassist.practice';
      const world = () => whileClosed(p, (k) => JSON.parse(localStorage.getItem(k)), key);
      const rest = ({ notes: _notes, stamp: _stamp, clock: _clock, time: _time, ...others }) => others;

      for (const [state, heading] of [['arrived', HERE], ['in_trip', 'On the way home'], ['ended', 'You have arrived.']]) {
        await p.open(`/ride/live/${id}`);
        await skipTo(p, heading);
        const moves = town && state !== 'ended'; // there the driver goes on by himself, so two looks at a page can differ
        const mine = moves ? null : await everyPage(p, RIDER_PAGES(id));
        const without = await world();
        await p.open(`/safety/${id}`);
        await p.heading('Are you in danger right now?').waitFor();
        await quiet(p);
        const before = town && await p.kept();
        let told = await toldDuring(p, async () => {
          await p.tap(KEEP);
          await p.reads(KEPT);
          await p.page.waitForTimeout(town ? 1500 : 0);
        });
        if (moves && told.length > 0) { // the driver may have gone on just now: then the app reads the ride again, and nothing else
          await quiet(p);
          if (wentOn(before, await p.kept())) told = told.filter((call) => call !== 'accounts');
        }
        assert.deepEqual(told, [], `${state}: keeping a note told the town something`);
        const withNote = await world();
        assert.equal(withNote.notes.length, 1, 'there is no note to compare with');
        if (!town) assert.deepEqual(rest(withNote), rest(without), `${state}: a note changed the saved data`);
        if (!moves) assert.deepEqual(await everyPage(p, RIDER_PAGES(id)), mine, `${state}: a page of the person who kept a note is different`);

        // The same ride as the phone of the driver has it, from the same two worlds.
        if (!town) {
          const asDriver = async (from) => {
            await whileClosed(p, ([k, w, ride]) => {
              w.entries.find((e) => e.ride.id === ride).side = 'driver';
              w.me.mode = 'driver';
              localStorage.setItem(k, JSON.stringify(w));
            }, [key, from, id]);
            return everyPage(p, DRIVER_PAGES(id));
          };
          assert.deepEqual(await asDriver(structuredClone(withNote)), await asDriver(structuredClone(without)), `${state}: the driver can notice a note of the rider`);
        }
        await whileClosed(p, ([k, w]) => { w.notes = []; localStorage.setItem(k, JSON.stringify(w)); }, [key, town ? await world() : without]);
      }
      if (town) return;
      // And the payment comes when it would have come.
      await keepNote(p, id);
      await p.comeBackAfter(PAID_AFTER - DAY / 2);
      assert.equal((await rideIn(p, id)).state, 'ended');
      await p.comeBackAfter(DAY);
      await p.heading(/./).waitFor();
      const { state, settlement } = await rideIn(p, id);
      assert.deepEqual([state, settlement?.how], ['settled', 'auto']);
    },
  },
  {
    name: 'Safety: a fare that an earlier version put on hold waits again, and money can be asked back',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      let id;
      if (p.run.town) {
        id = await bookHome(p);
        await skipTo(p, 'You have arrived.');
        await whileClosed(p, (mine) => {
          const world = JSON.parse(localStorage.getItem('blockassist-town.world'));
          Object.assign(world.entries.find((e) => e.id === mine), { unsafeAt: Date.now(), unsafeFrom: 'ended', endedHere: null });
          delete world.notes;
          localStorage.setItem('blockassist-town.world', JSON.stringify(world));
        }, id);
      } else {
        const { is, world } = JSON.parse(readFileSync(new URL('../../test/sim/fixtures/before-note.json', import.meta.url), 'utf8'));
        id = is.ended;
        await whileClosed(p, (old) => localStorage.setItem('blockassist.practice', JSON.stringify(old)), world);
      }
      await p.knowing(() => p.open('/rides'));
      await p.see('rides-after-hold', 'My rides');
      assert.ok(!/safety|for safety/i.test(await p.allText()), 'the list still speaks of a safety report');
      await p.open(`/ride/done/${id}`);
      await p.see('done-after-hold', 'You have arrived.');
      await myMoney(p);
      await p.open(`/problem/${id}`);
      await p.tap('No, everyone is all right');
      await p.tap('The driver was rude');
      await p.tap(/^All of it back/);
      await p.tap('Next');
      await p.tap('Next');
      await p.tap(/^Send to /);
      await p.heading('Check and send').waitFor({ state: 'detached' });
      assert.equal((await rideIn(p, id)).state, 'agreeing', 'no money could be asked back');
    },
  },
];
