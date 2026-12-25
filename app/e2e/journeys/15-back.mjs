import assert from 'node:assert/strict';
import { sameToTheMinute } from '../lib/person.mjs';
import { bookHome, moveIn, nextOffer } from '../lib/ways.mjs';

/** With the town another problem may come for this person at any moment; that is not what Back did. */
const textOf = async (p) => (await p.allText()).replace(/\d+ rides? (is|are) waiting\. About 4 minutes( each)?\./, '');

/** Something open over the page: the browser's Back closes it, and the page under it stays. */
async function backCloses(p, what, open, isOpen) {
  const [path, under] = [p.path(), await textOf(p)];
  await open();
  await isOpen().waitFor();
  await p.still();
  await p.page.evaluate(() => history.back());
  await isOpen().waitFor({ state: 'hidden' });
  await p.still();
  assert.equal(p.path(), path, `Back left the page under ${what}`);
  const after = await textOf(p);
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
      assert.equal((await p.saved()).entries.find((e) => e.ride.id === id).ride.state, 'searching', 'Back cancelled the ride');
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
