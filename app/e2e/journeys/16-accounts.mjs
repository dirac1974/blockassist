import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookHome, DAY, moveIn, myMoney, readCode, rideHome, signIn, signOut, typeCode } from '../lib/ways.mjs';

/** Saved by the app as it was before anybody could sign in: Ana, three rides, and one in the car. */
const OLD_WORLD = readFileSync(new URL('../../test/sim/fixtures/before-accounts.json', import.meta.url), 'utf8');
const PHONE = 'What is your cell phone number?';
const CODE = 'Type your code';
const wrongCode = (right, n = 1) => String((Number(right) + n) % 1_000_000).padStart(6, '0');

export default [
  {
    name: 'Signing up by email, with a mistake on the way',
    async go(run) {
      const p = await run.person();
      await p.open('/help');
      await p.heading('Help').waitFor();
      await p.open('/');
      await p.tap('Continue in English');
      await p.write('Cell phone number', '555 0134');
      await p.tap('Continue');
      await p.reads('A U.S. number has 10 digits, with the area code first.');
      await p.see('welcome-phone-short', PHONE);
      await p.tap('Use my email instead');
      await p.see('welcome-email', 'What is your email address?');
      await p.write('Email address', 'rosa');
      await p.tap('Continue');
      await p.reads(/needs an @/);
      await p.write('Email address', 'rosa@exmaple.com');
      await p.tap('Continue');
      await p.reads('It is for rosa@exmaple.com.');
      const first = await readCode(p);
      await p.tap('Change the email address');
      const field = p.page.getByLabel('Email address', { exact: true });
      assert.equal(await field.inputValue(), 'rosa@exmaple.com', 'what was typed is gone, so nobody can see the mistake');
      await p.write('Email address', 'rosa@example.com');
      await p.tap('Continue');
      await p.reads('It is for rosa@example.com.');
      const second = await readCode(p);
      if (first !== second) {
        await typeCode(p, first); // the code for the other address opens nothing
        await p.reads(/^That is not the code/);
      }
      await typeCode(p, await readCode(p));
      await p.heading('What is your first name?').waitFor();
      await p.write('First name', 'Rosa');
      await p.tap('Continue');
      await p.tap('I need rides');
      await p.tap('Skip for now');
      await p.tap('Start practicing');
      await p.heading('Where to?').waitFor();
      await p.page.evaluate(() => history.back()); // the questions are over: Back leaves the app's start, not into them
      await p.at('/help');
      await p.open('/me');
      await p.reads('r•••@example.com');
    },
  },
  ...['en', 'es'].map((lang) => ({
    name: `A wrong code and a code that is too old, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    async go(run) {
      const w = lang === 'en'
        ? { language: 'Continue in English', phone: 'Cell phone number', next: 'Continue', title: CODE, field: 'Your code', short: /^The code has 6 numbers/, wrong: /^That is not the code\. .* \d+ tr(y|ies) left\.$/, old: 'That code no longer works', again: 'Get a new code', restart: 'Start again', wait: /^You can get a new code in \d+ seconds?\.$/, ask: PHONE, name: 'What is your first name?' }
        : { language: 'Seguir en español', phone: 'Número de celular', next: 'Continuar', title: 'Escriba su código', field: 'Su código', short: /^El código tiene 6 números/, wrong: /^Ese no es el código\. .* Quedan? \d+ intentos?\.$/, old: 'Ese código ya no sirve', again: 'Pedir un código nuevo', restart: 'Empezar otra vez', wait: /^Puede pedir un código nuevo en \d+ segundos?\.$/, ask: '¿Cuál es su número de celular?', name: '¿Cuál es su nombre?' };
      const p = await run.person({ lang });
      const typed = async (code) => { await p.write(w.field, code); await p.tap(w.next); };
      await p.open('/');
      await p.tap(w.language);
      await p.write(w.phone, '+1 702.555.0134'); // pasted from somewhere
      await p.tap(w.next);
      await p.reads(/\(702\)\s555-0134/);
      await p.reads(w.wait);
      await typed('12');
      await p.reads(w.short);
      const code = await readCode(p);
      await typed(wrongCode(code));
      await p.reads(w.wrong);
      await p.see('welcome-wrong-code', w.title);
      for (let n = 2; n < 12 && !(await p.heading(w.old).count()); n++) { await typed(wrongCode(code, n)); await p.still(); }
      await p.see('welcome-old-code', w.old); // tried too many times
      await p.reads(w.wait);
      await p.page.evaluate(() => window.e2e.later(31_000));
      await p.text(w.wait).waitFor({ state: 'hidden' });
      await p.tap(w.again);
      await p.heading(w.title).waitFor();
      await p.comeBackAfter(DAY);
      await p.heading(w.old).waitFor(); // too old, and after a day nobody remembers the number
      await p.tap(w.restart);
      await p.heading(w.ask).waitFor();
      await p.write(w.phone, '7025550134');
      await p.tap(w.next);
      await typed(`Code: ${(await readCode(p)).replace(/(...)/, '$1 ')}.`); // the whole message pasted
      await p.heading(w.name).waitFor();
    },
  })),
  {
    name: 'Signing out during a ride and coming back to it',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await bookHome(p);
      await p.open('/me');
      await p.tap('Sign out');
      await p.see('me-sign-out', 'Sign out?');
      await p.reads(/^Your rides and your money stay on this phone.* Your ride keeps going/);
      await p.tap('Stay signed in');
      await p.heading('Ana').waitFor();
      await signOut(p);
      await p.see('welcome-back', PHONE);
      assert.equal(await p.has(/Ana/), false);
      await p.open(`/ride/live/${id}`);
      await p.at('/welcome');
      assert.ok(!p.page.url().includes(id), 'the address of the sign-in page names a ride');
      await signIn(p);
      await p.at(`/ride/live/${id}`); // no name, no questions, and the page that was asked for
      await p.heading('Looking for a driver').waitFor();
      await p.open('/me');
      await p.heading('Ana').waitFor();
      await p.reads('(•••) •••-0134');
    },
  },
  {
    name: 'A world saved before there were accounts belongs to the first person who signs in',
    async go(run) {
      const p = await run.person();
      const { id } = JSON.parse(OLD_WORLD).entries.find((e) => e.side === 'rider' && e.ride.state === 'settled').ride;
      await p.open('/help');
      await p.page.evaluate((world) => localStorage.setItem('blockassist.practice', world), OLD_WORLD);
      await p.open(`/receipt/${id}`);
      await p.heading(PHONE).waitFor(); // no language page and no questions: the app knows somebody was here
      await signIn(p);
      await p.at(`/receipt/${id}`);
      await p.heading('Receipt').waitFor();
      await p.open('/me');
      await p.heading('Ana').waitFor();
      await p.reads('Sam');
      await myMoney(p);
      await p.see('balance-old-world', 'My money');
      await p.open('/me/balance'); // with only the newest lines again
      await p.reloadsTheSame('my money from an old world');
      await signOut(p);
      await signIn(p, { phone: '702 555 0177' });
      await p.heading('What is your first name?').waitFor(); // the second person starts new
    },
  },
  {
    name: 'Two people on one phone see only their own rides and money',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const id = await rideHome(p);
      await p.tap('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
      const hers = await myMoney(p);
      await signOut(p);
      await p.open(`/receipt/${id}`);
      await p.at('/welcome');
      await signIn(p, { phone: '702 555 0199' });
      await p.write('First name', 'Luis');
      await p.tap('Continue');
      await p.tap('I need rides');
      await p.tap('Skip for now');
      await p.tap('Start practicing');
      await p.heading('Where to?').waitFor(); // not the receipt that somebody else wanted to see
      await p.tab('My rides');
      await p.reads('No rides yet');
      await p.open(`/receipt/${id}`);
      await p.reads('We cannot find this ride');
      assert.notEqual((await myMoney(p)).free, hers.free);
      await signOut(p);
      await signIn(p);
      await p.heading('Where to?').waitFor();
      assert.deepEqual(await myMoney(p), hers);
      await p.open(`/receipt/${id}`);
      await p.heading('Receipt').waitFor();
    },
  },
  {
    name: 'A sign-in that is given up leaves no number behind',
    async go(run) {
      const p = await run.person();
      const kept = () => p.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      await p.open('/');
      await p.tap('Continue in English');
      await p.write('Cell phone number', '702 555 0134');
      await p.tap('Continue');
      await p.heading(CODE).waitFor();
      assert.match(await kept(), /0134/);
      await p.tap('Change the number');
      await p.heading(PHONE).waitFor();
      await p.tap('Use my email instead');
      await p.heading('What is your email address?').waitFor();
      await p.page.waitForTimeout(300); // it is saved a moment after leaving the page
      assert.ok(!/0134/.test(await kept()), 'the number is still on this phone');
    },
  },
  {
    name: 'A damaged key to the test money is replaced, and the person is told once',
    async go(run) {
      const p = await run.person();
      const notice = 'Your account number is new';
      await moveIn(p);
      const { free, text } = await myMoney(p);
      assert.ok(!text.includes(notice), text);
      await signOut(p);
      await p.page.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('blockassist.testkey.')) localStorage.setItem(key, 'damaged');
      });
      await p.page.reload();
      await signIn(p);
      await p.heading('Where to?').waitFor();
      assert.equal((await myMoney(p)).free, free);
      await p.reads(notice);
      await p.see('balance-new-key', 'My money');
      await p.open('/me/money');
      await p.reads(notice);
      await p.see('money-new-key', 'How your money is held', { money: true });
      await p.tap('OK');
      await p.text(notice).waitFor({ state: 'hidden' });
      assert.ok(!(await myMoney(p)).text.includes(notice), 'the notice came back');
    },
  },
];
