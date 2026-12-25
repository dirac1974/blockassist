import assert from 'node:assert/strict';
import { ASK, cleansTheOther, driveOne, forgot, hearNumber, moveIn, nextOffer, OFFER, PAID_AFTER, skipTo, type, whoRides } from '../lib/ways.mjs';

const noTabs = async (p, where) => assert.equal(await p.page.getByRole('navigation').filter({ visible: true }).count(), 0, `the tabs are there ${where}`);

/**
 * What the phone keeps if it took a ride under way for over, because its clock was wrong. The app is closed first, by
 * opening a file that is not a page of it: while it runs, the next answer makes it save its own copy over this one.
 */
const erase = async (p, id) => {
  await p.open('/metadata.json');
  await p.page.evaluate(eraseSaved, id);
};

const eraseSaved = (mine) => {
  const key = ['blockassist-town.world', 'blockassist.practice'].find((k) => localStorage.getItem(k));
  const world = JSON.parse(localStorage.getItem(key));
  const entry = world.entries.find((e) => (e.id ?? e.ride.id) === mine);
  const area = { id: '', name: '', detail: '', at: [-115.15, 36.15], kind: 'address' };
  const ride = entry.ride ?? entry; // with the town, the terms hold the places
  Object.assign(ride, { rider: { id: '', firstName: '', photo: null, ridesCompleted: 0, ridesAllGood: 0 }, route: { ...ride.route, points: [] } });
  Object.assign(entry.ride ?? entry.terms, { pickup: area, dropoff: area });
  if (entry.terms) Object.assign(entry, { forgotten: true, salt: '', heard: null, drive: null });
  entry.approach.points = [];
  localStorage.setItem(key, JSON.stringify(world));
};

/**
 * What a page says while the fare is on its way. With the town the rider may say "All good" 8 to 20 seconds after the end;
 * then it has arrived, and the chain says so too. Until then the words have to be there.
 */
async function untilPaid(p, check) {
  const text = await p.allText();
  const paid = p.run.town && (await p.saved()).entries.find((e) => e.side === 'driver').ride.state === 'settled';
  if (!paid) check(text);
}

const wrongNumber = (right, n) => String((Number(right) + n) % 10_000).padStart(4, '0');

export default [
  {
    name: 'Driving: no thanks, accept, a wrong number, the right one, and the earnings',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Omar', drives: true });
      await p.see('drive-offline', 'You are offline');
      await p.tap('Go online');
      await p.see('drive-waiting', 'You are online');
      await nextOffer(p);
      await p.see('drive-offer', OFFER);
      await noTabs(p, 'during an offer');
      await p.tap('No thanks');
      await p.reads('There is no penalty. The next ride will show here.');
      await p.see('drive-said-no', 'You are online');

      const fare = await nextOffer(p);
      await p.tap('Accept this ride');
      await p.see('drive-to-pickup', /^\d+ minutes? to /);
      await noTabs(p, 'on the way to the pickup');
      await p.reloadsTheSame('driving to the pickup');
      await p.tap('I’m here');
      await p.see('drive-really-here', 'Are you at the pickup?');
      await p.tap('Not yet');
      await p.tap('Skip ahead');
      await p.see('drive-at-pickup', 'You are at the pickup');
      await p.tap('I’m here');
      await p.see('drive-show-word', /^Show \w+ this word$/);
      await p.reloadsTheSame('showing the word');

      const number = await hearNumber(p);
      await p.see('drive-type-number', ASK);
      await type(p, wrongNumber(number, 1));
      await p.reads(/^That did not match\. .* 4 tries left\.$/);
      await p.see('drive-wrong-number', ASK);
      await type(p, number);
      await p.see('drive-in-trip', /minutes? to go$/);
      await noTabs(p, 'during the ride');
      await p.reloadsTheSame('driving the rider');
      const rider = await whoRides(p);
      await p.tap('We have arrived');
      await p.see('drive-really-end', 'End the ride here?');
      await p.tap('Keep driving');
      await p.tap('Skip ahead');
      await p.heading('You are at the drop-off').waitFor();
      await p.tap('We have arrived');
      await p.see('drive-earned', 'You earned');
      assert.equal((await p.amounts())[0], fare, 'the driver earns something else than was offered');
      await untilPaid(p, (text) => {
        assert.match(text, /\| Yours on [A-Z][a-z]+day at \d+:\d\d [AP]M, or sooner if your rider says all is good\. \|/);
        assert.match(text, /You do not have to wait 3 real days here\./);
      });
      await p.reloadsTheSame('earned');
      await forgot(p, rider);
      await p.open('/drive');
      await p.tap('Stop for now');
      await p.see('drive-offline-after', 'You are offline');
      assert.equal((await p.amounts())[0], fare, '"Earned today" is not the fare');

      await p.tab('Earnings');
      await p.see('earnings-later', 'Earnings');
      await untilPaid(p, (text) => assert.match(text, new RegExp(`Arriving later \\| \\$${(fare / 100).toFixed(2).replace('.', '\\.')}`)));
      await p.comeBackAfter(PAID_AFTER + 60_000);
      await p.see('earnings-now', 'Earnings');
      const earned = await p.allText();
      assert.match(earned, new RegExp(`Earned so far \\| \\$${(fare / 100).toFixed(2).replace('.', '\\.')}`));
      assert.match(earned, /\| [^|]+, [\d.]+ miles? \| [^|]+, (night|morning|afternoon|evening) \|/, 'a ride is not listed by area, distance and rough time');
      await forgot(p, rider);
    },
  },
  {
    name: 'Driving: five wrong numbers, giving up a ride, and leaving after ten minutes',
    async go(run) {
      const p = await run.person({ way: 'wide' });
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      const accept = async () => { await nextOffer(p); await p.tap('Accept this ride'); };
      const arrive = async () => {
        await p.tap('Skip ahead');
        await p.heading('You are at the pickup').waitFor(); // before that, the app asks whether it is true
        await p.tap('I’m here');
        await p.heading(/^Show \w+ this word$/).waitFor();
      };

      await accept();
      await arrive();
      const number = await hearNumber(p);
      for (let n = 1; n <= 5; n++) {
        await type(p, wrongNumber(number, n));
        await (n < 5 ? p.reads(new RegExp(`^That did not match\\. .* ${5 - n} tr(y|ies) left\\.$`)) : p.heading('This ride cannot start').waitFor());
      }
      await p.see('drive-locked', 'This ride cannot start');
      await p.reloadsTheSame('locked');
      const locked = await whoRides(p);
      await p.changes(() => p.skipUnless('Your rider cancelled the ride'));
      await p.see('drive-rider-cancelled', 'Your rider cancelled the ride');
      await forgot(p, locked);
      await p.open('/drive');
      await p.tap(/Look for the next ride|See the new ride/);

      await accept();
      const givenUp = await whoRides(p);
      await p.tap('I can’t do this ride');
      await p.see('drive-give-up', 'Give up this ride?');
      await p.tap('Yes, give it up');
      await p.see('drive-gave-up', 'You gave up this ride');
      await forgot(p, givenUp);
      await p.open('/drive');
      await p.tap(/Look for the next ride|See the new ride/);

      await accept();
      await arrive();
      assert.equal(await p.has('Nobody came. Leave'), false, 'the driver may leave before ten minutes have passed');
      await p.tap('Skip ahead');
      await p.tap('Nobody came. Leave');
      await p.see('drive-leave', /^Leave without/);
      await p.tap('Yes, leave');
      await p.see('drive-left', 'You left the pickup');
      await p.tap('Stop for now');

      const driven = await driveOne(p);
      await p.open(`/problem/${driven.id}`);
      await p.see('drive-problem-wide', /./);
      assert.equal(await p.page.getByTestId('ride-map').count(), 0, 'beside a driver’s problem there is a map of the ride');
      await p.open('/drive');
      await p.tap('Stop for now');
      await p.tab('Earnings');
      await p.heading('Earnings').waitFor();
      assert.match(await p.allText(), /Earned so far \| \$0\.00/, 'cancelled rides, or one not paid yet, earned something');
    },
  },
  {
    name: 'Driving: a phone that erased the pickup too early says so, and the ride can still be given up or ended',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      await nextOffer(p);
      await p.tap(/^Accept/);
      await p.heading(/^\d+ minutes? to /).waitFor();
      await erase(p, (await whoRides(p)).id);
      await p.open('/drive');
      await p.see('drive-erased', 'We no longer have this pickup');
      await p.reads(/erased the name and both addresses/);
      await p.open('/help');
      assert.ok(!/ to \.| to $/m.test(await p.allText()), `Help names a place that is not there: ${await p.allText()}`);
      await p.open('/drive');
      await p.tap('Give up this ride');
      await p.see('drive-erased-give-up', 'Give up this ride?');
      await p.tap('Yes, give it up');
      await p.heading('You gave up this ride').waitFor();
      await p.tap(/Look for the next ride|See the new ride/);

      await nextOffer(p);
      await p.tap(/^Accept/);
      await p.tap('Skip ahead');
      await p.heading('You are at the pickup').waitFor();
      await p.tap('I’m here');
      await p.heading(/^Show \w+ this word$/).waitFor();
      const { id } = await whoRides(p);
      await erase(p, id);
      await p.open('/drive');
      await p.see('drive-erased-word', 'Show your rider this word');
      await type(p, await hearNumber(p));
      await p.see('drive-erased-trip', 'We no longer have the drop-off');
      await p.tap('We have arrived');
      await p.see('drive-erased-end', 'End the ride here?');
      await p.tap('Keep driving');
      await p.heading('We no longer have the drop-off').waitFor();
      await p.tap('We have arrived');
      await p.tap('Yes, end it here');
      await p.heading('You earned').waitFor();
      await cleansTheOther(p);
    },
  },
  {
    name: 'Driving: something left in the car, in Spanish on a small phone, and nobody is named',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p, { name: 'Omar', drives: true });
      const rider = await driveOne(p);
      await p.open('/me');
      await p.tap(/^Language/);
      await p.tap('Español', 'radio');
      Object.assign(p, { lang: 'es', names: ['Omar'] });
      await p.open('/drive');
      await p.see('drive-earned', 'Usted ganó');
      await p.tap(/^Informar de un problema/);
      await p.tap('No, todos están bien');
      await p.tap('Dejaron algo en mi auto');
      const note = 'Un paraguas azul. Mi teléfono es 702 555 0100.';
      await p.write('¿Qué es y cómo pueden comunicarse con usted?', note);
      await p.see('driver-lost-words', '¿Qué quedó en el auto?');
      await p.tap('Siguiente');
      await p.tap('Enviar a su pasajero');
      await p.see('driver-lost-sent', 'Su pasajero tiene su mensaje');
      const sent = await p.allText();
      const waits = sent.includes('Su pasajero todavía no ha contestado');
      const faster = run.town && /Su pasajero contestó|ya no se pueden enviar mensajes/.test(sent); // the rider has already answered, or paid
      assert.ok(waits || faster, `the page does not say that there is no answer yet: ${sent}`);
      if (waits) await p.changes(() => p.tap('Adelantar')); // an answer, or the rider says first that all is good, and then the messages are closed
      const answered = (await p.text('Su pasajero contestó').count()) > 0;
      if (answered) await p.see('driver-lost-answer', 'Su pasajero tiene su mensaje');
      await p.reloadsTheSame('what was said about something lost');
      const now = await p.allText();
      const answer = now.match(/\| Su pasajero \| ([^|]+)/)?.[1].trim();
      const paid = run.town && now.includes('ya no se pueden enviar mensajes'); // since the look above: the answer stays, and only the notice about it goes
      if (!paid) assert.equal(answer !== 'Nada todavía.', now.includes('Su pasajero contestó'), `the page shows as the answer: ${answer}`);
      await forgot(p, rider);
      await p.comeBackAfter(PAID_AFTER + 60_000);
      await p.open('/drive/earnings');
      await p.see('earnings-now', 'Ganancias');
      await p.open(`/problem/${rider.id}`);
      await p.heading('Su pasajero tiene su mensaje').waitFor();
      const kept = await p.allText();
      for (const words of [note, answer]) assert.ok(kept.includes(words), `gone after the fare was paid: ${words}`); // or nobody gets the thing back
      await forgot(p, rider);
    },
  },
  {
    name: 'Driving: the rider asks for money back, and stays "your rider" to the end',
    async go(run) {
      const p = await run.person({ way: 'small' });
      await moveIn(p, { name: 'Omar', drives: true });
      const rider = await driveOne(p, { early: true });
      await skipTo(p, 'Your rider reported a problem');
      await p.see('drive-problem', 'Your rider reported a problem');
      await forgot(p, rider);
      await p.open('/drive');
      await p.tap('See what your rider says');
      await p.see('driver-asked', /^Your rider asks for \$[\d.]+ back$/);
      await p.open('/drive/earnings');
      await p.see('earnings-held', 'Earnings');
      await p.reads('You and your rider can still agree');
      await p.open(`/problem/${rider.id}`);
      await p.tap(/^Give \$[\d.]+ back$/);
      await p.tap('Yes, agree');
      await p.see('driver-agreed', 'You and your rider agreed');
      await p.reads('This is settled, so your phone no longer keeps these words.');
      await forgot(p, rider);
      await p.open(`/problem/${rider.id}`);
      await p.tap('See my earnings');
      await p.see('earnings-refunded', 'Earnings');
      await p.reads(/^Your rider got \$[\d.]+ back\. /);
    },
  },
];
