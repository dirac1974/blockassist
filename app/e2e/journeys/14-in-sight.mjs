import { familiar } from '../lib/words.mjs';
import { ASK, bookHome, hearNumber, HERE, moveIn, nextOffer, OFFER, ON_THE_WAY, skipTo, type } from '../lib/ways.mjs';

// The longest names of all that the practice world can put together in one ride, so the result does not hang on the dice.
const FROM = familiar('Welcome to Las Vegas sign'); // shown to the driver as "South end of the Strip"
const TO = familiar('Lou Ruvo Center for Brain Health');
const LONG = { firstName: 'Marisol', signWord: 'TANGERINE' };

/** What nobody should have to scroll for, on the phones people have. */
const onScreen = (width, height) => ({
  name: `In sight without scrolling at ${width}x${height}: the arrival, the offer and the number pad`,
  async go(run) {
    const p = await run.person();
    await p.page.setViewportSize({ width, height });
    await p.open('/');
    await p.tap('Continue in English');
    await p.write('Cell phone number', '702 555 0134');
    await p.tap('Continue');
    await p.heading('Type your code').waitFor();
    await p.still();
    await p.inSight({ 'the code': p.page.getByRole('img', { name: /^Your code: / }), 'the field for it': p.page.getByLabel('Your code', { exact: true }), Continue: p.control('Continue') });
    await moveIn(p, { phone: '702 555 0135' });
    const id = await bookHome(p);
    await skipTo(p, ON_THE_WAY);
    await p.page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight; });
    await skipTo(p, HERE);
    const arrival = {
      'the sign word': p.page.getByRole('img', { name: /^Your sign word is/ }),
      'the rule about the plate': p.page.getByText(/^Get in only if .* the plate is/),
      'the four digits': p.page.getByRole('img', { name: /^Your number is \d\D+\d\D+\d\D+\d$/ }),
    };
    await p.still();
    await p.inSight(arrival); // for somebody who had scrolled down
    const changed = async (wrongNumbers) => {
      await p.page.evaluate(({ id, wrongNumbers, LONG }) => {
        const world = JSON.parse(localStorage.getItem('blockassist.practice'));
        const { ride } = world.entries.find((e) => e.ride.id === id);
        ride.driver.firstName = LONG.firstName;
        Object.assign(ride, { signWord: LONG.signWord, pinAttempts: wrongNumbers });
        localStorage.setItem('blockassist.practice', JSON.stringify(world));
      }, { id, wrongNumbers, LONG });
      await p.page.reload();
      await p.heading(`${LONG.firstName} is here`).waitFor();
      await p.still();
    };
    await changed(1);
    await p.inSight({ ...arrival, 'what went wrong': p.page.getByText('4 tries left. Read it slowly.') });
    await run.picture(p.page, `in-sight-arrival-again-${width}x${height}`, 'phone en');
    await changed(0);
    await p.inSight(arrival);
    await run.picture(p.page, `in-sight-arrival-${width}x${height}`, 'phone en');

    const d = await run.person();
    await d.page.setViewportSize({ width, height });
    await moveIn(d, { name: 'Omar', drives: true });
    await d.tap('Go online');
    await nextOffer(d);
    await d.page.evaluate(({ FROM, TO }) => {
      const world = JSON.parse(localStorage.getItem('blockassist.practice'));
      Object.assign(world.desk.offer.ride, { pickup: FROM, dropoff: TO, needs: { wheelchair: false, walker: true, doorHelp: true, serviceAnimal: true } });
      localStorage.setItem('blockassist.practice', JSON.stringify(world));
    }, { FROM, TO });
    await d.page.reload();
    await d.heading(OFFER).waitFor();
    await d.reads(TO.name);
    await d.still();
    await d.inSight({
      'the price': d.page.getByText(/^\$\d+\.\d\d$/), 'the pickup': d.page.getByText(/^Pickup: /), 'the destination': d.page.getByText(/^Ride: /),
      'the walker': d.page.getByText('Has a walker for the trunk'), 'the help to the door': d.page.getByText('Wants door-to-door help'), 'the animal': d.page.getByText('Brings a service animal'),
      Accept: d.control(/^Accept/), 'No thanks': d.control('No thanks'),
    });
    await run.picture(d.page, `in-sight-offer-${width}x${height}`, 'phone en');
    await d.tap(/^Accept/);
    await d.tap('Skip ahead');
    await d.tap('I’m here');
    const number = await hearNumber(d);
    const pad = { 'what the rider says': d.page.getByRole('img', { name: /my number is/ }), Erase: d.control('Erase') };
    for (const digit of '0123456789') pad[`the key ${digit}`] = d.page.getByRole('button', { name: digit, exact: true });
    await d.still();
    await d.inSight(pad);
    await type(d, String((Number(number) + 1) % 10_000).padStart(4, '0'));
    await d.reads(/^That did not match/);
    await d.heading(ASK).waitFor();
    await d.still();
    await d.inSight({ ...pad, 'why it did not work': d.page.getByText(/^That did not match/) });
    await run.picture(d.page, `in-sight-pad-${width}x${height}`, 'phone en');
  },
});

export default [onScreen(390, 844), onScreen(360, 640), onScreen(390, 700)];
