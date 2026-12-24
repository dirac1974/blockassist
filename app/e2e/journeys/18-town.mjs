import assert from 'node:assert/strict';
import { cleansTheOther, bookHome, moveIn, myMoney, ON_THE_WAY, rideHome, skipTo } from '../lib/ways.mjs';

// About the test program on this computer itself, so these run only with --town.
const kept = (p) => p.page.evaluate(() => Object.fromEntries(['blockassist.practice', 'blockassist-town.world'].map((key) => [key, localStorage.getItem(key)])));

/** Rides home and asks for a quarter back. */
async function reportRude(p) {
  const id = await rideHome(p);
  const [fare] = await p.amounts();
  await p.tap('Something went wrong');
  await p.tap('No, everyone is all right');
  await p.tap('The driver was rude');
  await p.tap(/^A quarter back/, 'radio');
  await p.tap('Next');
  await p.tap('Next');
  await p.tap(/^Send to/);
  await p.heading(/^Waiting for/).waitFor();
  return { fare, now: async () => (await p.saved()).entries.find((e) => e.ride.id === id).ride };
}

/** However it ended: the driver may answer at any moment. */
const OVER = /^A fixed rule settled it$| agreed$|whole fare back$/;

export default [
  {
    name: 'Giving in with the test program: the driver gets the whole fare',
    town: true,
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const { fare, now } = await reportRude(p);
      await p.tap(/^Drop this problem/);
      await p.tap('Yes, drop it');
      await p.see('town-gave-in', 'You dropped the problem');
      const { state, settlement } = await now();
      assert.deepEqual([state, settlement.how, settlement.driverCents, settlement.refundCents], ['settled', 'conceded', fare, 0]);
      const money = await myMoney(p);
      assert.deepEqual([money.free, money.held], [10_000 - fare, 0]);
    },
  },
  {
    name: 'Seven days without an agreement with the test program: a fixed rule decides',
    town: true,
    offline: true,
    async go(run) {
      for (let another = 1; ; another += 1) { // the driver may agree or give in before that; then somebody else rides
        const p = await run.person();
        await moveIn(p, { phone: `702 555 02${String(10 + another)}` });
        const { fare, now } = await reportRude(p);
        for (let i = 0; i < 12 && (await now()).state !== 'settled'; i += 1) {
          if ((await now()).state === 'panel') {
            const page = p.heading(/^No neighbors could be drawn$|^Finding five neighbors$/);
            await page.or(p.heading(OVER)).first().waitFor();
            if (!(await page.count())) break; // it went on while we looked
            await p.see(await p.heading('No neighbors could be drawn').count() ? 'town-no-neighbors' : 'town-before-the-draw', /^No neighbors could be drawn$|^Finding five neighbors$|^A fixed rule settled it$/);
            assert.ok(!/could not decide/.test(await p.allText()), 'the page speaks of neighbors who were never asked');
          }
          await p.control(/^Skip ahead$|^Ask the neighbors to decide$/).or(p.heading(OVER)).first().waitFor();
          if (await p.has('Skip ahead') || await p.heading(OVER).count()) await p.changes(() => p.skipUnless(OVER));
          else { // the driver answered with words only, or with an offer: then it is the person's turn, and no time passes
            await p.tap('Ask the neighbors to decide');
            await p.changes(() => p.tap('Yes, ask the neighbors'));
          }
        }
        const { settlement } = await now();
        if (settlement.how !== 'fallback') {
          assert.ok(another < 5, 'five drivers agreed before the seventh day');
          continue;
        }
        await p.see('town-fixed-rule', 'A fixed rule settled it');
        assert.ok(!/could not decide/.test(await p.allText()), 'the page speaks of neighbors who were never asked');
        assert.equal(settlement.refundCents + settlement.driverCents, fare);
        const money = await myMoney(p);
        assert.deepEqual([money.free, money.held], [10_000 - settlement.driverCents, 0]);
        return;
      }
    },
  },
  {
    name: 'Neighbors decide with the test program, in Spanish',
    town: true,
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      const { fare, now } = await reportRude(p);
      await p.tap('Ask the neighbors to decide');
      await p.tap('Yes, ask the neighbors');
      await p.heading('Finding five neighbors').waitFor();
      const problem = p.path();
      await p.open('/me');
      await p.tap(/^Language/);
      await p.tap('Español', 'radio');
      const { driver } = await now();
      Object.assign(p, { lang: 'es', names: ['Ana', driver?.firstName ?? ''].filter(Boolean) });
      await p.open(problem);
      await p.see('town-finding', 'Buscando cinco vecinos');
      await p.reads(/El reloj de aquí va en el pasado, así que ese número ya se podría consultar/);
      const over = /^Sus vecinos decidieron$|^No se devuelve dinero$|^Lo resolvió una regla fija$/;
      for (let i = 0; i < 10 && !(await p.heading(over).count()); i += 1) {
        if (await p.heading('Sus vecinos están decidiendo').count()) await p.see('town-deciding', /^Sus vecinos están decidiendo$|^Sus vecinos decidieron$|^No se devuelve dinero$/); // it may go on while we look
        await p.changes(() => p.skipUnless(over, 'Adelantar'));
      }
      await p.see('town-decided', over);
      const { settlement } = await now();
      assert.equal(settlement.refundCents + settlement.driverCents, fare);
    },
  },
  {
    name: 'Changing to the test program and back: nothing moves between the two',
    town: true,
    async go(run) {
      const p = await run.person({ chosen: false });
      await moveIn(p);
      await bookHome(p);
      const practice = await myMoney(p);
      assert.ok(practice.held > 0);
      await p.open('/me/money');
      await p.heading('How your money is held').waitFor();
      assert.ok(!(await p.allText()).includes('held by a program'), 'plain practice speaks of a program');
      assert.equal((await kept(p))['blockassist-town.world'], null, 'practice has written something for the town');

      await p.open('/me');
      await p.tap(/^Use the test program on this computer/);
      await p.see('town-switch-on', 'Use the test program on this computer?');
      await p.tap('Stay here');
      await p.page.getByRole('dialog').waitFor({ state: 'hidden' });
      await p.tap(/^Use the test program on this computer/);
      await p.tap('Yes, use it');
      const before = (await kept(p))['blockassist.practice'];
      await moveIn(p, { name: 'Bea', phone: '702 555 0177' });
      const connected = await myMoney(p);
      assert.deepEqual([connected.free, connected.held], [10_000, 0], 'money came along');
      await p.open('/me/money');
      await p.see('town-money', 'How your money is held', { money: true });
      await p.reads(/held by a program on this computer, not by the app\. Nobody checked who the neighbors here are\. We play them\./);
      assert.equal((await kept(p))['blockassist.practice'], before, 'the practice rides changed meanwhile');
      await cleansTheOther(p, 'blockassist.practice');

      await p.open('/me');
      await p.see('town-me', 'Bea');
      await p.tap(/^Practice without the test program/);
      await p.see('town-switch-off', 'Practice without the test program?');
      await p.tap('Yes, go back');
      await p.at(/^\/ride/);
      const back = await myMoney(p);
      assert.deepEqual([back.free, back.held], [practice.free, practice.held]);
      await p.open('/me');
      await p.heading('Ana').waitFor();
    },
  },
  ...['en', 'es'].map((lang) => ({
    name: `The test program is closed and started again, ${lang === 'en' ? 'in English' : 'in Spanish'}`,
    town: true,
    async go(run) {
      const w = lang === 'en'
        ? { gone: 'The test program on this computer does not answer', cancel: 'Cancel this ride', yes: 'Yes, cancel the ride', nothing: /Nothing was sent\.$/, again: 'The test program was started again', begin: 'Begin again', where: 'Where to?', leave: 'Practice without the test program' }
        : { gone: 'El programa de prueba de esta computadora no responde', cancel: 'Cancelar este viaje', yes: 'Sí, cancelar el viaje', nothing: /No se envió nada\.$/, again: 'El programa de prueba se inició de nuevo', begin: 'Empezar otra vez', where: '¿A dónde va?', leave: 'Practicar sin el programa de prueba' };
      const p = await run.person({ way: lang === 'en' ? 'phone' : 'dark', clock: 'running' });
      await moveIn(p);
      await bookHome(p);
      const live = p.path();
      await skipTo(p, ON_THE_WAY);
      if (lang === 'es') { // the ways that lead here are written in English
        await p.open('/me');
        await p.tap(/^Language/);
        await p.tap('Español', 'radio');
        Object.assign(p, { lang, names: ['Ana'] });
        await p.open(live);
        await p.control(w.cancel).waitFor(); // the town also serves the pages, so this one has to be there before it closes
      }
      await run.town.stop();
      await p.reads(w.gone);
      await p.inspect(`town-gone${lang === 'es' ? '-es' : ''}`);
      await p.tap(w.cancel);
      await p.tap(w.yes);
      await p.reads(w.nothing);
      await p.inspect(`town-not-sent${lang === 'es' ? '-es' : ''}`);
      assert.equal(await p.page.evaluate(() => localStorage.getItem('blockassist-town.on')), 'yes', 'the app changed to practice by itself');

      await run.town.start();
      await p.page.reload();
      await p.reads(w.again);
      await p.inspect(`town-restarted${lang === 'es' ? '-es' : ''}`);
      await p.tap(w.begin);
      await p.text(w.again).waitFor({ state: 'hidden' });
      await p.open('/ride');
      await p.heading(w.where).waitFor();
    },
  })),
];
