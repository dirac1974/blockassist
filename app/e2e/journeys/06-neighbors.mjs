import assert from 'node:assert/strict';
import { cents } from '../lib/person.mjs';
import { moveIn } from '../lib/ways.mjs';
import { places } from '../lib/words.mjs';

const DECIDED = /^The neighbors decided$|^Too few neighbors could tell$/;

/** A reviewer never sees where, who or how to reach them. */
function staysPrivate(text) {
  for (const place of places) assert.ok(!text.includes(place), `the case shows the place "${place}"`);
  assert.ok(!/\d{3}[-. ]\d{4}/.test(text), 'the case shows a phone number');
  assert.ok(!/\b\d{1,2}:\d{2}\b/.test(text), `the case shows an exact time: ${text}`);
}

export default [
  {
    name: 'Neighbor: reads a case, votes, sees the result, and steps aside from another',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await p.tap(/^Your neighbors need a fair decision/);
      await p.see('review-desk', 'Your neighbors need a fair decision');
      const waiting = p.page.getByRole('listitem').locator('a, button, [role=button], [role=link]').filter({ visible: true });
      await waiting.nth(1).waitFor();
      await waiting.first().click();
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
      await p.see('review-sent', 'Your answer is in');
      assert.ok(!/The middle|Rider gets back/.test(await p.allText()), 'other answers show before voting ends');
      await p.reloadsTheSame('answer sent');

      for (let i = 0; i < 8 && !(await p.heading(DECIDED).count()); i++) await p.changes(() => p.tap('Skip ahead'));
      await p.see('review-result', DECIDED);
      const text = await p.allText();
      const [, back, driver] = text.match(/Rider gets back \| (\$[\d.]+).*?Driver gets \| (\$[\d.]+)/) ?? assert.fail(`no split in: ${text}`);
      assert.equal(cents(back) + cents(driver), fare, 'the two parts are not the fare');

      await p.tap(/^Back$/); // to the list, not to the question that is already answered
      await p.at('/review');
      await p.open(first);
      await p.tap('Done');
      await p.heading('Where to?').waitFor();
      await p.tap(/^Your neighbors need a fair decision/);
      await p.heading('Your neighbors need a fair decision').waitFor();
      await p.reads('Your ride credit so far');
      await waiting.first().click();
      await p.heading('What would be fair?').waitFor();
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
