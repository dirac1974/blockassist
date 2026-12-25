import assert from 'node:assert/strict';
import { cents } from '../lib/person.mjs';
import { bookHome, DAY, hearNumber, moveIn, myMoney, nextOffer, PAID_AFTER, readCode, rideHome, skipTo, type } from '../lib/ways.mjs';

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
      await skipTo(p, 'You have arrived.');
      await p.tap('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
    }
    await p.see('price-not-enough', 'Your ride home');
    const text = await p.allText();
    const [, missing, free, price] = text.match(/You need (\$[\d.]+) more \| This ride costs \$[\d.]+, and you can spend (\$[\d.]+)\..*?(\$[\d.]+) \| This price will not change/) ?? assert.fail(`no missing amount in: ${text}`);
    assert.equal(cents(missing) + cents(free), cents(price), 'what is missing and what is there are not the price');
    assert.equal(await p.has('Book this ride'), false);
    const path = p.path();
    await p.tap('Add practice money');
    await p.see('price-add-money', 'Add practice money');
    await p.tap(/^Add \$/);
    await p.page.getByRole('dialog').waitFor({ state: 'hidden' }); // the money can be there a moment before that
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
      await p.reads(/ is paid on [A-Z][a-z]+day at \d+:\d\d [AP]M\.$/);
      const waiting = await myMoney(p);
      assert.ok(waiting.held > 0, 'the fare is not set aside any more before it is paid');
      if (!run.town) { // the test program goes straight on to the payment
        await p.comeBackAfter(2 * DAY);
        assert.equal((await myMoney(p)).held, waiting.held, 'the driver was paid before three days were over');
      }
      await p.comeBackAfter(PAID_AFTER + 60_000 - (run.town ? 0 : 2 * DAY)); // nobody says anything, and the driver is paid
      const paid = await myMoney(p);
      assert.deepEqual([paid.free, paid.held], [15_000 - waiting.held, 0]);
      await p.see('balance-paid', 'My money');
      await p.tap(/was paid/);
      await p.heading('Receipt').waitFor();
    },
  },
  {
    name: 'My money and signing out, in Spanish',
    async go(run) {
      const p = await run.person({ lang: 'es', names: ['Rosa'] });
      await p.open('/');
      await p.tap('Seguir en español');
      await p.tap('Usar mi correo');
      await p.see('welcome-email', '¿Cuál es su correo electrónico?');
      await p.write('Correo electrónico', 'rosa@example.com');
      await p.tap('Continuar');
      await p.write('Su código', await readCode(p));
      await p.tap('Continuar');
      await p.write('Nombre', 'Rosa');
      await p.tap('Continuar');
      await p.tap('Necesito viajes');
      await p.tap('Omitir por ahora');
      await p.tap('Empezar a practicar');
      await p.heading('¿A dónde va?').waitFor();
      await p.page.evaluate(() => { // five dollars are not enough for any ride
        const world = JSON.parse(localStorage.getItem('blockassist.practice'));
        world.money[0].cents = 500;
        localStorage.setItem('blockassist.practice', JSON.stringify(world));
      });
      await p.page.reload();
      await p.tap(/^Casa/);
      await p.tap('Sí, pasen por mí aquí');
      await p.see('price-not-enough', 'Su viaje a casa');
      await p.tap('Agregar dinero de práctica');
      await p.see('price-add-money', 'Agregar dinero de práctica');
      await p.tap(/^Agregar \$/);
      await p.control('Pedir este viaje').waitFor();
      await p.open('/me/balance');
      await p.see('balance', 'Mi dinero');
      await p.open('/me/money');
      await p.see('money', 'Cómo se guarda su dinero', { money: true });
      await p.open('/me');
      await p.see('me', 'Rosa');
      await p.tap('Salir de la cuenta');
      await p.see('me-sign-out', '¿Salir de la cuenta?');
      await p.tap('Sí, salir');
      await p.see('welcome-back', '¿Cuál es su número de celular?');

      await p.page.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('blockassist.testkey.')) localStorage.setItem(key, 'damaged');
      });
      await p.page.reload();
      await p.tap('Usar mi correo');
      await p.write('Correo electrónico', 'rosa@example.com');
      await p.tap('Continuar');
      await p.write('Su código', await readCode(p));
      await p.tap('Continuar');
      await p.heading('¿A dónde va?').waitFor();
      await p.open('/me/balance');
      await p.reads('Su número de cuenta es nuevo');
      await p.see('balance-new-key', 'Mi dinero');
      await p.tap('Entendido');
      await p.text('Su número de cuenta es nuevo').waitFor({ state: 'hidden' });

      await p.open('/ride');
      await p.tap(/^Casa/);
      await p.tap('Sí, pasen por mí aquí');
      await p.tap('Pedir este viaje');
      await p.at(/^\/ride\/live\//);
      while (!(await p.heading(/ ya llegó/).count())) await p.changes(() => p.tap('Adelantar'));
      await p.open(p.path().replace('/ride/live', '/safety'));
      await p.see('safety', '¿Está en peligro ahora mismo?');
      await p.tap('Guardar una nota en este teléfono');
      await p.reads('La nota está en este teléfono');
      await p.see('safety-kept', '¿Está en peligro ahora mismo?');
      await p.tap('Notas en este teléfono');
      await p.see('notes', 'Notas en este teléfono');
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
      await p.heading('You are at the pickup').waitFor(); // before that, the app asks whether it is true
      await p.tap('I’m here');
      await type(p, await hearNumber(p));
      await p.tap('Skip ahead');
      await p.heading('You are at the drop-off').waitFor();
      await p.tap('We have arrived');
      await p.heading('You earned').waitFor();
      const before = await myMoney(p);
      assert.equal(before.free, 10_000);
      assert.match(before.text, new RegExp(`Arriving from driving \\| See your earnings \\| \\$${(fare / 100).toFixed(2)}`));
      await p.see('balance-driver', 'My money');
      await p.comeBackAfter(PAID_AFTER + 60_000);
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
