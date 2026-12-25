import assert from 'node:assert/strict';
import { readCode } from '../lib/ways.mjs';

// The words are written out here, not taken from the app's dictionaries, so a changed button is noticed.
const EN = {
  headline: 'A ride at one fixed price.', language: 'Continue in English', phoneTitle: 'What is your cell phone number?', phoneLabel: 'Cell phone number', codeTitle: 'Type your code', codeLabel: 'Your code', nameTitle: 'What is your first name?', nameLabel: 'First name', next: 'Continue',
  role: 'What brings you here, Rosa?', rider: 'I need rides', home: 'Where is home?', skip: 'Skip for now', how: 'This is practice', start: 'Start practicing',
  where: 'Where to?', homeRow: /^Home/, pickup: 'Pick you up here?', yes: 'Yes, pick me up here', price: 'Your ride home', fixed: 'This price will not change.', book: 'Book this ride',
  searching: 'Looking for a driver', skipWait: 'Skip ahead', coming: /minutes? away$|is almost here$/, here: /is here$/, number: 'Then tell your driver this number', riding: 'On the way home',
  arrived: 'You have arrived.', pay: 'All good, pay the driver', thanks: 'Thank you, Rosa', receiptButton: 'See your receipt', receipt: 'Receipt', settled: 'You said all was good',
  back: 'Back', done: 'Done', rides: 'My rides', paid: /Paid/,
};
const ES = {
  headline: /precio/, language: 'Seguir en español', phoneTitle: '¿Cuál es su número de celular?', phoneLabel: 'Número de celular', codeTitle: 'Escriba su código', codeLabel: 'Su código', nameTitle: '¿Cuál es su nombre?', nameLabel: 'Nombre', next: 'Continuar',
  role: '¿Qué necesita, Rosa?', rider: 'Necesito viajes', home: '¿Dónde está su casa?', skip: 'Omitir por ahora', how: 'Esto es práctica', start: 'Empezar a practicar',
  where: '¿A dónde va?', homeRow: /^Casa/, pickup: '¿Pasamos por usted aquí?', yes: 'Sí, pasen por mí aquí', price: 'Su viaje a casa', fixed: 'Este precio no va a cambiar.', book: 'Pedir este viaje',
  searching: 'Buscando un auto', skipWait: 'Adelantar', coming: /llega en \d+ minutos?$|está por llegar$/, here: /ya llegó$/, number: 'Luego diga este número a quien maneja', riding: 'En camino a casa',
  arrived: 'Ya llegó.', pay: 'Todo bien, pagar el viaje', thanks: 'Gracias, Rosa', receiptButton: 'Ver su recibo', receipt: 'Recibo', settled: 'Usted dijo que todo estuvo bien',
  back: 'Atrás', done: 'Listo', rides: 'Mis viajes', paid: /Pagado/,
};

/** The sign first shows its blank back. It has to turn over by itself, or the rider has no word to check the car by. */
async function signTurnsOver(p) {
  p.run.step('the sign turns over');
  await p.release(); // the turn needs the clock
  await p.page.waitForFunction(() => {
    const plate = [...document.querySelectorAll('[role="img"]')].find((e) => /^Your sign word is /.test(e.getAttribute('aria-label') ?? '') && e.getClientRects().length);
    const word = plate?.getAttribute('aria-label').replace('Your sign word is ', '');
    const text = word && [...plate.querySelectorAll('*')].find((e) => !e.childElementCount && e.textContent === word);
    if (!text) return false;
    let shown = 1;
    for (let e = text; e !== plate; e = e.parentElement) {
      const { opacity, transform } = getComputedStyle(e);
      shown *= Number(opacity);
      if (transform !== 'none' && Math.abs(new DOMMatrix(transform).m22 - 1) > 0.00001) return false; // still on its way round
    }
    return shown > 0.99;
  }, null, { timeout: 5000 });
  await p.hold();
}

async function firstRide(p, w) {
  await p.open('/');
  await p.see('welcome-language', w.headline);
  await p.tap(w.language);
  await p.see('welcome-phone', w.phoneTitle);
  await p.write(w.phoneLabel, '702 555 0134');
  await p.tap(w.next);
  await p.see('welcome-code', w.codeTitle);
  await p.write(w.codeLabel, await readCode(p));
  await p.tap(w.next);
  await p.see('welcome-name', w.nameTitle);
  await p.write(w.nameLabel, 'Rosa');
  await p.tap(w.next);
  await p.see('welcome-role', w.role);
  await p.tap(w.rider);
  await p.see('welcome-home', w.home);
  await p.tap(w.skip);
  await p.see('welcome-practice', w.how);
  await p.tap(w.start);

  await p.see('ride-where-to', w.where);
  const homeBefore = await p.box(w.homeRow);
  p.taps = 0;
  await p.tap(w.homeRow);
  await p.see('ride-pickup', w.pickup);
  await p.tap(w.yes);
  await p.see('ride-price', w.price);
  await p.reads(w.fixed);
  const [price] = await p.amounts();
  assert.ok(price >= 700, `the price is ${price} cents, under the lowest fare`);
  await p.tap(w.book);
  const { taps } = p;
  await p.see('live-searching', w.searching);
  assert.equal((await p.amounts())[0], price, 'the price changed after booking');

  await p.tap(w.skipWait);
  await p.heading(w.coming).waitFor();
  if (p.motion !== 'reduce') await signTurnsOver(p);
  await p.see('live-driver-coming', w.coming);
  await p.tap(w.skipWait);
  await p.see('live-driver-here', w.here);
  await p.heading(w.number).waitFor();
  await p.skipUnless(w.riding, w.skipWait); // with the town the driver may have typed the number by now
  await p.see('live-in-trip', w.riding);
  await p.tap(w.skipWait);
  await p.see('done-arrived', w.arrived);
  assert.ok((await p.amounts()).includes(price), 'the fare at the end is not the price that was booked');
  await p.tap(w.pay);

  await p.see('done-thanks', w.thanks);
  assert.ok((await p.amounts()).includes(price), 'the amount paid is not the price that was booked');
  await p.tap(w.receiptButton);
  await p.see('receipt-paid', w.receipt);
  await p.reads(w.settled);
  assert.ok((await p.amounts()).includes(price), 'the receipt shows another price');
  await p.tap(w.back);
  await p.tap(w.done);
  await p.heading(w.where).waitFor();
  await p.still();
  assert.deepEqual(await p.box(w.homeRow), homeBefore, 'Home is in another place after the first ride');
  await p.tab(w.rides);
  await p.see('my-rides', w.rides);
  await p.reads(w.paid);
  assert.ok((await p.amounts()).includes(price), 'the list of rides does not show the fare');
  return taps;
}

export default [
  {
    name: 'First ride home, in English, in three taps',
    async go(run) {
      const p = await run.person({ motion: 'no-preference' });
      const taps = await firstRide(p, EN);
      assert.equal(taps, 3, `booking a ride home took ${taps} taps`);
    },
  },
  {
    name: 'First ride home, in Spanish',
    async go(run) {
      const p = await run.person({ lang: 'es', names: ['Rosa'] });
      await firstRide(p, ES);
    },
  },
];
