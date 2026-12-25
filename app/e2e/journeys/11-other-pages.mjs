import assert from 'node:assert/strict';
import { moveIn } from '../lib/ways.mjs';

const PAGES = [
  ['/ride', 'ride-where-to', 'Where to?'], ['/me', 'me', 'Ana'], ['/me/places', 'places-list', 'My places'], ['/me/people', 'people-empty', 'My people'], ['/me/needs', 'needs', 'What I need'],
  ['/me/balance', 'balance', 'My money'], ['/me/money', 'money', 'How your money is held', { money: true }], ['/help', 'help', 'Help'], ['/community', 'community', 'Neighbors decide what is fair'], ['/drive-setup', 'drive-setup', 'Your car'],
  ['/drive', 'drive-as-rider', 'You are set up to ride'],
];
const tour = (way, wayName) => ({
  name: `Every other page, ${wayName}`,
  async go(run) {
    const p = await run.person({ way });
    await moveIn(p);
    for (const [path, name, heading, options] of PAGES) {
      await p.open(path);
      await p.see(name, heading, options);
    }
    await p.open('/me');
    for (const [row, name, heading] of [[/^My name/, 'me-name', /name/i], [/^Language/, 'me-language', 'Language'], [/^How fast/, 'me-speed', 'How fast time goes'], [/^Your next ride/, 'me-next-ride', 'Your next ride']]) {
      await p.tap(row);
      await p.see(name, heading);
      await p.page.keyboard.press('Escape');
      await p.page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
  },
});

export default [
  tour('phone', 'on a phone'),
  tour('dark', 'in the dark'),
  tour('wide', 'on a computer'),
  {
    name: 'The page where neighbors decide, on a phone, in the dark and on a computer',
    async go(run) {
      for (const way of ['phone', 'dark', 'wide']) {
        const p = await run.person({ way });
        await moveIn(p);
        await p.open('/review');
        await p.see('review-desk', 'Your neighbors need a fair decision');
      }
    },
  },
  {
    name: 'Choosing the pickup place by hand, and saying what you need',
    async go(run) {
      const p = await run.person({ location: null });
      await moveIn(p);
      await p.tap('Search for another place');
      await p.see('find', 'Find a place');
      await p.write('Name or address', 'zzzz');
      await p.reads(/^Nothing found for|^We cannot search every address right now/);
      await p.inspect('find-nothing');
      await p.write('Name or address', 'sunrise hosp');
      await p.tap(/^Sunrise Hospital/);
      await p.see('pickup-unknown', 'Where should we pick you up?'); // never a guess
      await p.reads('We cannot find you');
      await p.tap('Point to it on the map');
      await p.see('pickup-map', 'Move the map to your spot');
      await p.page.getByRole('group', { name: /^Map for choosing/ }).focus();
      await p.page.keyboard.press('ArrowRight');
      await p.tap('Pick me up here');
      await p.heading('Your ride to Sunrise Hospital').waitFor();
      await p.tap(/^Back$/);
      await p.tap('Choose another place');
      await p.tap(/^Home/);
      await p.heading('Pick you up here?').waitFor();
      await p.tap('Yes, pick me up here');
      await p.heading('Your ride to Sunrise Hospital').waitFor();
      await p.reads('This price will not change.');
      const [price] = await p.amounts();
      await p.tap(/^Do you need help/);
      await p.see('price-needs', 'Do you need help?');
      await p.tap(/^Wheelchair or scooter/, 'switch');
      await p.tap('Done');
      await p.page.getByRole('dialog').waitFor({ state: 'hidden' });
      await p.reads('We will tell your driver');
      assert.equal((await p.amounts())[0], price, 'needing a wheelchair car changed the price');
      await p.tap('How this price is made');
      await p.see('price-lines', 'How this price is made');
      const lines = await p.amounts();
      assert.ok(lines.includes(price), 'the price lines do not end in the price');
    },
  },
];
