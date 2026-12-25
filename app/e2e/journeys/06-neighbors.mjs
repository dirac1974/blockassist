import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { whyNoSecondGroup } from '../lib/chain.mjs';
import { cents } from '../lib/person.mjs';
import { ASKED, moveIn, untilAsked } from '../lib/ways.mjs';
import { places } from '../lib/words.mjs';

const DECIDED = /^The neighbors decided$|^Too few neighbors could tell$/;

/** A reviewer never sees where, who or how to reach them. */
function staysPrivate(text) {
  for (const place of places) assert.ok(!text.includes(place), `the case shows the place "${place}"`);
  assert.ok(!/\d{3}[-. ]\d{4}/.test(text), 'the case shows a phone number');
  assert.ok(!/\b\d{1,2}:\d{2}\b/.test(text), `the case shows an exact time: ${text}`);
}

async function openCase(p) {
  await untilAsked(p);
  await p.page.getByRole('listitem').locator('a, button, [role=button], [role=link]').filter({ visible: true }).first().click();
  await p.heading('What would be fair?').waitFor();
  return p.path();
}

/** With the town: says yes to a case until this person is one of the five, and shows what stands there otherwise. */
async function oneOfTheFive(p) {
  for (let i = 0; i < 8; i += 1) {
    const path = await openCase(p);
    await p.tap('Choose my answer');
    await p.tap('Half back', 'radio');
    await p.tap('Send my answer');
    await p.tap('Yes, send it');
    await p.see('review-said-yes', 'You said yes');
    await p.reads('Thank you. There is nothing more to do now.');
    await p.reloadsTheSame('said yes');
    for (let j = 0; j < 4 && await p.heading('You said yes').count(); j += 1) await p.changes(() => p.skipUnless(/^Your answer is in$|^You were not needed this time$/));
    if (await p.heading('Your answer is in').count()) return path;
    if (await p.heading('You were not needed this time').count()) await p.see('review-not-needed', 'You were not needed this time');
    for (let j = 0; j < 8 && !(await p.heading(DECIDED).count()); j += 1) await p.changes(() => p.skipUnless(DECIDED));
    await p.reads(/^You were not one of the five\./);
  }
  return assert.fail('eight times not one of the five');
}

/** The program refuses this person's next "yes", as it does when they have six cases. That takes too long to reach here. */
async function refuseTheSeventh(p) {
  const { address, errors, instructions } = JSON.parse(readFileSync(new URL('../../../contracts/idl/jury.json', import.meta.url), 'utf8'));
  const mark = Buffer.from(instructions.find((i) => i.name === 'claim_seat').discriminator);
  const { code } = errors.find((e) => e.name === 'TooManySeats');
  await p.context.route('**/town', (route) => {
    const { call, ask } = JSON.parse(route.request().postData() ?? '{}');
    return call === 'send' && Buffer.from(ask.message, 'base64').includes(mark) ? route.fulfill({ json: { ok: { sent: 'refused', program: address, error: code } } }) : route.fallback();
  });
}

export default [
  ...['en', 'es'].map((lang) => ({
    name: `Neighbor with the test program: has all the cases one person can take, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    town: true,
    async go(run) {
      const w = lang === 'en'
        ? { choose: 'Choose my answer', half: 'Half back', send: 'Send my answer', yes: 'Yes, send it', full: 'You have all the cases you can take', later: /When one of the others is done, you can answer this one/, again: /Try again/, next: 'See my cases', desk: ASKED }
        : { choose: 'Elegir mi respuesta', half: 'Devolver la mitad', send: 'Enviar mi respuesta', yes: 'Sí, enviarla', full: 'Ya tiene todos los casos que puede tomar', later: /Cuando termine uno de los otros, podrá contestar este/, again: /Intente de nuevo/, next: 'Ver mis casos', desk: 'Sus vecinos necesitan una decisión justa' };
      const p = await run.person({ way: lang === 'en' ? 'phone' : 'small' });
      await moveIn(p);
      const path = await openCase(p);
      if (lang === 'es') {
        await p.open('/me');
        await p.tap(/^Language/);
        await p.tap('Español', 'radio');
        Object.assign(p, { lang, names: ['Ana'] });
        await p.open(path);
      }
      await refuseTheSeventh(p);
      await p.tap(w.choose);
      await p.tap(w.half, 'radio');
      await p.tap(w.send);
      await p.tap(w.yes);
      await p.see('review-full', w.full);
      await p.reads(w.later);
      assert.ok(!w.again.test(await p.allText()), 'the page says to try again, which cannot help');
      await p.tap(w.next);
      await p.at('/review');
      await p.heading(w.desk).waitFor(); // it is still there, to be answered later
    },
  })),
  {
    name: 'Neighbor with the test program: says yes, seals the answer, opens it, and sees the result',
    town: true,
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await p.open('/review');
      await p.see('review-nobody-asks', 'Neighbor reviews');
      const path = await oneOfTheFive(p);
      await p.see('review-sealed', 'Your answer is in');
      await p.reads(/this phone opens your answer by itself/);
      assert.ok(!/The middle|Rider gets back/.test(await p.allText()), 'other answers show before voting ends');
      await p.reloadsTheSame('answer sealed');
      const kept = await p.page.evaluate((id) => JSON.parse(localStorage.getItem('blockassist-town.world')).cases.find((c) => c.id === id), path.split('/').at(-1));
      assert.ok(kept?.ballot, 'the answer is not on this phone');
      await p.open('/me');
      await p.tap('Sign out');
      await p.see('me-sign-out-answer', 'Sign out?');
      await p.reads(/An answer of yours to a case still waits on this phone\./);
      await p.tap('Stay signed in');
      await p.open(path);
      await p.heading('Your answer is in').waitFor();
      for (let i = 0; i < 8 && !(await p.heading(DECIDED).count()); i += 1) await p.changes(() => p.skipUnless(DECIDED));
      await p.see('review-town-result', DECIDED);
      await p.reads(/^You chose the same\.$|^You chose something else\.|^Your answer is not one of these\. It came in time|^Your answer came in time/); // the last two if their group could not decide
      await p.reloadsTheSame('decided');
      await p.open('/community');
      await p.heading(/./).waitFor();
      await p.inspect('town-community');
      await p.reads(/Its number comes from an outside service, but the clock here runs in the past/);
    },
  },
  {
    name: 'Neighbor with the test program: their group cannot decide, and another one does',
    town: true,
    twoGroups: true,
    async go(run) {
      const UNDECIDED = 'Your group could not decide';
      let p = null;
      let path = '';
      let looked = false;
      const speak = async (now, words, next, short, name) => {
        await p.open('/me');
        await p.tap(now);
        await p.tap(next, 'radio');
        Object.assign(p, { lang: short, names: ['Ana'] });
        await p.open(path);
        await p.heading(words).waitFor();
        await p.inspect(name);
      };
      const saved = () => p.page.evaluate((id) => JSON.parse(localStorage.getItem('blockassist-town.world')).cases.find((c) => c.id === id), path.split('/').at(-1));
      // About one try in eight does not get to a second group, for a good reason. A new person has a town of their own; in the same
      // town the problems get older together, and all of them would be too late.
      for (let turn = 0; ; turn += 1) {
        assert.ok(turn < 5, 'five people, and no second group for any of them');
        p = await run.person();
        await moveIn(p);
        path = await oneOfTheFive(p);
        if ((await saved()).round === 1) continue; // asked only for the second group
        for (let i = 0; i < 8 && !(await p.heading(UNDECIDED).count()); i += 1) await p.changes(() => p.skipUnless(UNDECIDED));
        await p.see('review-group-undecided', UNDECIDED);
        await p.reads(/^Your answer came in time, but too few in your group gave an amount\./);
        if (!looked) {
          await p.reloadsTheSame('group undecided');
          await speak(/^Language/, 'Su grupo no pudo decidir', 'Español', 'es', 'review-group-undecided');
          await speak(/^Idioma/, UNDECIDED, 'English', 'en', 'review-group-undecided');
          looked = true;
        }
        for (let i = 0; i < 8 && !(await p.heading(DECIDED).count()); i += 1) await p.changes(() => p.skipUnless(DECIDED));
        if (await p.heading('The neighbors decided').count()) break;
        await p.see('review-no-other-group', 'Too few neighbors could tell');
        await p.reads(/^Your answer came in time, but too few in your group gave an amount\./);
        assert.ok(whyNoSecondGroup(await saved()), 'no second group decided, and nothing says why');
      }
      await p.see('review-other-group', 'The neighbors decided');
      await p.reads(/^Your answer is not one of these\. It came in time/);
      assert.ok(!/You chose/.test(await p.allText()), 'the page compares the answer with those of another group');
      await speak(/^Language/, 'Los vecinos decidieron', 'Español', 'es', 'review-other-group');
    },
  },
  {
    name: 'Neighbor with the test program, in Spanish: from the invitation to "said yes"',
    town: true,
    async go(run) {
      const p = await run.person({ way: 'dark' });
      await moveIn(p);
      const path = await openCase(p);
      await p.open('/me');
      await p.tap(/^Language/);
      await p.tap('Español', 'radio');
      Object.assign(p, { lang: 'es', names: ['Ana'] });
      await p.open(path);
      await p.see('review-case', '¿Qué sería justo?');
      await p.tap('Elegir mi respuesta');
      await p.tap('Devolver la mitad', 'radio');
      await p.tap('Enviar mi respuesta');
      await p.tap('Sí, enviarla');
      await p.see('review-said-yes', 'Usted dijo que sí');
      await p.open('/community');
      await p.heading(/./).waitFor();
      await p.inspect('town-community');
    },
  },
  {
    name: 'Neighbor with the test program: the app was closed when the answer had to be opened',
    town: true,
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const path = await oneOfTheFive(p);
      const { number } = (await p.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist-town.world')))).town;
      await p.open('/metadata.json'); // not the app
      for (let i = 0; i < 30; i += 1) await run.town.ask('skip', { town: number, ride: path.split('/').at(-1) });
      await p.open(path);
      await p.heading(DECIDED).waitFor();
      await p.reads(/^Your answer did not count\. It had to be sent and opened in time/);
      await p.inspect('review-missed');
      // The played people never give in while neighbors vote, though the program lets them. So the end of this case is told differently.
      for (const [how, by, title, short] of [['concession', 'driver', 'The driver gave in', 'gave-in'], ['agreement', null, 'The rider and the driver agreed', 'agreed']]) {
        await p.open('/metadata.json'); // an app that is open could save its own copy over the change
        await p.page.evaluate(([id, change]) => {
          const world = JSON.parse(localStorage.getItem('blockassist-town.world'));
          const one = world.cases.find((c) => c.id === id);
          Object.assign(one, { closed: true });
          Object.assign(one.announced.settled, change);
          if (change.how === 'concession') Object.assign(one.announced.settled, { riderCents: one.announced.settled.riderCents + one.announced.settled.driverCents, driverCents: 0 });
          world.stamp.revision += 1000;
          localStorage.setItem('blockassist-town.world', JSON.stringify(world));
        }, [path.split('/').at(-1), { how, by }]);
        await p.open(path);
        await p.heading(title).waitFor();
        await p.reads(/^Your answer was not needed in the end\./);
        assert.ok(!/fixed rule|did not count|You chose/.test(await p.allText()), 'the page still gives another reason');
        await p.inspect(`review-${short}`);
      }
    },
  },
  {
    name: 'Neighbor: reads a case, votes, sees the result, and steps aside from another',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const waiting = p.page.getByRole('listitem').locator('a, button, [role=button], [role=link]').filter({ visible: true });
      if (run.town) await openCase(p);
      else {
        await p.tap(/^Your neighbors need a fair decision/);
        await p.see('review-desk', ASKED);
        await waiting.nth(1).waitFor();
        await waiting.first().click();
      }
      await p.see('review-case', 'What would be fair?');
      staysPrivate(await p.allText());
      assert.equal(await p.page.locator('[role=main]').filter({ visible: true }).last().locator('image, img').count(), 0, 'the case shows a picture of somebody');
      const first = p.path();
      await p.tap('Choose my answer');
      await p.see('review-answer', 'How much should the rider get back?');
      const [fare] = await p.amounts();
      await p.tapUnready('Send my answer');
      await p.reads('Choose one answer first.');
      await p.tap('Half back', 'radio');
      await p.tap('Send my answer');
      await p.see('review-confirm', 'Send this answer?');
      await p.tap('Yes, send it');
      await p.see(run.town ? 'review-said-yes' : 'review-sent', run.town ? 'You said yes' : 'Your answer is in');
      assert.ok(!/The middle|Rider gets back/.test(await p.allText()), 'other answers show before voting ends');
      await p.reloadsTheSame('answer sent');

      for (let i = 0; i < 12 && !(await p.heading(DECIDED).count()); i++) await p.changes(() => p.skipUnless(DECIDED));
      await p.see('review-result', DECIDED);
      const text = await p.allText();
      const [, back, driver] = text.match(/Rider gets back \| (\$[\d.]+).*?Driver gets \| (\$[\d.]+)/) ?? assert.fail(`no split in: ${text}`);
      assert.equal(cents(back) + cents(driver), fare, 'the two parts are not the fare');

      await p.tap(/^Back$/); // to the list, not to the question that is already answered
      await p.at('/review');
      await p.open(first);
      await p.tap('Done');
      await p.heading('Where to?').waitFor();
      if (run.town) {
        await p.open('/review');
        await p.reads('Your ride credit so far');
        await openCase(p);
      } else {
        await p.tap(/^Your neighbors need a fair decision/);
        await p.heading(ASKED).waitFor();
        await p.reads('Your ride credit so far');
        await waiting.first().click();
        await p.heading('What would be fair?').waitFor();
      }
      const second = p.path();
      assert.notEqual(second, first);
      await p.tap('I know these people');
      await p.see('review-step-aside', 'Do you know one of them?');
      await p.tap('Yes, step aside');
      await p.reads('You stepped aside');
      await p.inspect('review-stepped-aside');
      await p.open(second);
      await p.reads('This one is not open to you');
    },
  },
];
