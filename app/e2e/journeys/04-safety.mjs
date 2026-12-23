import assert from 'node:assert/strict';
import { bookHome, DAY, moveIn, skipTo } from '../lib/ways.mjs';

export default [
  {
    name: 'Safety: call and text links, no text box, and neighbors never see a report',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await p.tab('Me');
      await p.tap(/^My people/);
      await p.tap('Add a person');
      await p.see('people-add', 'Who would you text?');
      await p.write('Name', 'Luz');
      await p.write('Cell phone number', '(702) 555-0134');
      await p.tap('Save this person');
      await p.reads('Luz');
      await p.see('people-list', 'My people');

      await p.open('/ride');
      const id = await bookHome(p);
      await skipTo(p, 'On the way to Home');
      await p.tap('Help');
      await p.see('help-during-ride', 'Help');
      await p.reads('Text Luz');
      await p.showsWholeMessage('Your message');
      await p.tap(/^My ride to/);
      await p.see('problem-during-ride', 'Is anyone hurt or in danger?');
      await p.tap('Yes, or I felt in danger');
      await p.see('safety', 'Are you in danger right now?');

      const link = async (name) => (await p.control(name, 'link').getAttribute('href')) ?? '';
      assert.equal(await link('Call 911'), 'tel:911');
      const sms = new URL(await link('Text my people'));
      assert.equal(sms.protocol, 'sms:');
      assert.equal(sms.pathname, '7025550134', 'the text goes to another number');
      assert.equal(sms.searchParams.get('body'), 'Please call me. I may need help.');
      assert.equal(await p.page.getByRole('textbox').count(), 0, 'there is a text box on the safety page');
      for (const words of ['BlockAssist does not contact 911 for you.', 'Nobody at BlockAssist will see this or answer you.', 'a trained person would contact you']) await p.reads(words);

      await p.tap('Report this as a safety problem');
      await p.see('safety-confirm', 'Report this as a safety problem?');
      await p.tap('Yes, report it');
      await p.reads('This ride is on hold for safety');
      await p.see('safety-held', 'Are you in danger right now?');
      await p.reloadsTheSame('safety hold');
      assert.equal(await p.page.getByRole('textbox').count(), 0, 'there is a text box on the safety page');

      // Not now and not after every deadline there is.
      for (const wait of [0, 9 * DAY]) {
        await p.comeBackAfter(wait);
        await p.heading('Are you in danger right now?').waitFor();
        const { entries } = await p.saved();
        const { state, problem, settlement } = entries.find((e) => e.ride.id === id).ride;
        assert.deepEqual([state, problem?.panel ?? null, settlement], ['safety_hold', null, null], 'a safety report went on to somebody');
        await p.open('/review');
        await p.heading(/fair decision|Neighbor reviews/).waitFor();
        assert.ok(!/safety|unsafe|danger/i.test(await p.allText()), 'the neighbor page mentions safety');
        await p.open(`/review/${id}`);
        await p.reads('This one is not open to you');
        await p.open(`/safety/${id}`);
      }
      await p.open('/rides');
      await p.reads(/The fare is on hold/);
    },
  },
];
