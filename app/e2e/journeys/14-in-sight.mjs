import { ASK, bookHome, hearNumber, HERE, moveIn, nextOffer, OFFER, ON_THE_WAY, skipTo, type } from '../lib/ways.mjs';

/** What nobody should have to scroll for, on the phones people have. */
const onScreen = (width, height) => ({
  name: `In sight without scrolling at ${width}x${height}: the arrival, the offer and the number pad`,
  async go(run) {
    const p = await run.person();
    await p.page.setViewportSize({ width, height });
    await moveIn(p);
    await bookHome(p);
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
    await p.page.reload();
    await p.heading(HERE).waitFor();
    await p.still();
    await p.inSight(arrival);
    await run.picture(p.page, `in-sight-arrival-${width}x${height}`, 'phone en');

    const d = await run.person();
    await d.page.setViewportSize({ width, height });
    await moveIn(d, { name: 'Omar', drives: true });
    await d.tap('Go online');
    await nextOffer(d);
    // The longest offer there is: a rider who needs three things.
    await d.page.evaluate(() => {
      const world = JSON.parse(localStorage.getItem('blockassist.practice'));
      world.desk.offer.ride.needs = { wheelchair: false, walker: true, doorHelp: true, serviceAnimal: true };
      localStorage.setItem('blockassist.practice', JSON.stringify(world));
    });
    await d.page.reload();
    await d.heading(OFFER).waitFor();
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
