import assert from 'node:assert/strict';
import { sameToTheMinute } from '../lib/person.mjs';
import { bookHome, moveIn, nextOffer } from '../lib/ways.mjs';

/** Something open over the page: the browser's Back closes it, and the page under it stays. */
async function backCloses(p, what, open, isOpen) {
  const path = p.path();
  await p.unlessItGoesOn(async () => {
    if (p.path() !== path) await p.open(path); // the question had closed by itself, so Back left the page
    await backClosesOnce(p, what, open, isOpen);
  });
}

async function backClosesOnce(p, what, open, isOpen) {
  const [path, under] = [p.path(), await p.allText()];
  await open();
  await isOpen().waitFor();
  await p.still();
  await p.page.evaluate(() => history.back());
  await isOpen().waitFor({ state: 'hidden' });
  await p.still();
  assert.equal(p.path(), path, `Back left the page under ${what}`);
  const after = await p.allText();
  if (!sameToTheMinute(after, under)) assert.equal(after, under, `Back changed the page under ${what}`);
}

export default [
  {
    name: 'The browser’s Back closes what is open, and nothing else',
    async go(run) {
      const p = await run.person();
      const dialog = () => p.page.getByRole('dialog');
      await moveIn(p);
      await backCloses(p, 'the search', () => p.tap('Search for another place'), () => p.heading('Find a place'));
      await p.tap(/^Home/);
      await p.heading('Pick you up here?').waitFor();
      await p.tap('Yes, pick me up here');
      await p.reads('This price will not change.');
      await backCloses(p, 'the needs', () => p.tap(/^Do you need help/), dialog);
      await backCloses(p, 'the price lines', () => p.tap('How this price is made'), dialog);
      await p.page.evaluate(() => history.back()); // nothing is open now, so this one does go back
      await p.heading('Pick you up here?').waitFor();
      await p.open('/ride');
      const id = await bookHome(p);
      await backCloses(p, 'the question about cancelling', () => p.tap('Cancel this ride'), dialog);
      const { state } = (await p.saved()).entries.find((e) => e.ride.id === id).ride;
      assert.ok(state === 'searching' || (run.town && ['on_the_way', 'arrived'].includes(state)), `after Back the ride is ${state}`);
      await p.open('/me');
      await p.heading('Ana').waitFor();
      await backCloses(p, 'the question about starting over', () => p.tap('Start over'), dialog);
      await backCloses(p, 'the next ride', () => p.tap(/^Your next ride/), dialog);

      const d = await run.person();
      await moveIn(d, { name: 'Omar', drives: true });
      await d.tap('Go online');
      await nextOffer(d);
      await d.tap(/^Accept/);
      await d.heading(/^\d+ minutes? to /).waitFor();
      await backCloses(d, 'the question about giving up', () => d.tap('I can’t do this ride'), () => d.page.getByRole('dialog'));
    },
  },
];
