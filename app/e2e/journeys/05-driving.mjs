import assert from 'node:assert/strict';
import { ASK, DAY, hearNumber, moveIn, nextOffer, OFFER, type } from '../lib/ways.mjs';

const noTabs = async (p, where) => assert.equal(await p.page.getByRole('navigation').filter({ visible: true }).count(), 0, `the tabs are there ${where}`);

const wrongNumber = (right, n) => String((Number(right) + n) % 10_000).padStart(4, '0');

export default [
  {
    name: 'Driving: no thanks, accept, a wrong number, the right one, and the earnings',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Omar', drives: true });
      await p.see('drive-offline', 'You are offline');
      await p.tap('Go online');
      await p.see('drive-waiting', 'You are online');
      await nextOffer(p);
      await p.see('drive-offer', OFFER);
      await noTabs(p, 'during an offer');
      await p.tap('No thanks');
      await p.reads('There is no penalty. The next ride will show here.');
      await p.see('drive-said-no', 'You are online');

      const fare = await nextOffer(p);
      await p.tap('Accept this ride');
      await p.see('drive-to-pickup', /^\d+ minutes? to /);
      await noTabs(p, 'on the way to the pickup');
      await p.reloadsTheSame('driving to the pickup');
      await p.tap('I’m here');
      await p.see('drive-really-here', 'Are you at the pickup?');
      await p.tap('Not yet');
      await p.tap('Skip ahead');
      await p.see('drive-at-pickup', 'You are at the pickup');
      await p.tap('I’m here');
      await p.see('drive-show-word', /^Show \w+ this word$/);
      await p.reloadsTheSame('showing the word');

      const number = await hearNumber(p);
      await p.see('drive-type-number', ASK);
      await type(p, wrongNumber(number, 1));
      await p.reads(/^That did not match\. .* 4 tries left\.$/);
      await p.see('drive-wrong-number', ASK);
      await type(p, number);
      await p.see('drive-in-trip', /minutes? to go$/);
      await noTabs(p, 'during the ride');
      await p.reloadsTheSame('driving the rider');
      await p.tap('We have arrived');
      await p.see('drive-really-end', 'End the ride here?');
      await p.tap('Keep driving');
      await p.tap('Skip ahead');
      await p.heading('You are at the drop-off').waitFor();
      await p.tap('We have arrived');
      await p.see('drive-earned', 'You earned');
      assert.equal((await p.amounts())[0], fare, 'the driver earns something else than was offered');
      await p.reloadsTheSame('earned');
      await p.tap('Stop for now');
      await p.see('drive-offline-after', 'You are offline');
      assert.equal((await p.amounts())[0], fare, '"Earned today" is not the fare');

      await p.tab('Earnings');
      await p.see('earnings-later', 'Earnings');
      assert.match(await p.allText(), new RegExp(`Arriving later \\| \\$${(fare / 100).toFixed(2).replace('.', '\\.')}`));
      await p.comeBackAfter(DAY + 60_000);
      await p.see('earnings-now', 'Earnings');
      assert.match(await p.allText(), new RegExp(`Earned so far \\| \\$${(fare / 100).toFixed(2).replace('.', '\\.')}`));
    },
  },
  {
    name: 'Driving: five wrong numbers, giving up a ride, and leaving after ten minutes',
    async go(run) {
      const p = await run.person({ way: 'wide' });
      await moveIn(p, { name: 'Omar', drives: true });
      await p.tap('Go online');
      const accept = async () => { await nextOffer(p); await p.tap('Accept this ride'); };
      const arrive = async () => {
        await p.tap('Skip ahead');
        await p.heading('You are at the pickup').waitFor(); // before that, the app asks whether it is true
        await p.tap('I’m here');
        await p.heading(/^Show \w+ this word$/).waitFor();
      };

      await accept();
      await arrive();
      const number = await hearNumber(p);
      for (let n = 1; n <= 5; n++) {
        await type(p, wrongNumber(number, n));
        await (n < 5 ? p.reads(new RegExp(`^That did not match\\. .* ${5 - n} tr(y|ies) left\\.$`)) : p.heading('This ride cannot start').waitFor());
      }
      await p.see('drive-locked', 'This ride cannot start');
      await p.reloadsTheSame('locked');
      await p.changes(() => p.tap('Skip ahead'));
      await p.see('drive-rider-cancelled', /cancelled the ride$/);
      await p.tap(/Look for the next ride|See the new ride/);

      await accept();
      await p.tap('I can’t do this ride');
      await p.see('drive-give-up', 'Give up this ride?');
      await p.tap('Yes, give it up');
      await p.see('drive-gave-up', 'You gave up this ride');
      await p.tap(/Look for the next ride|See the new ride/);

      await accept();
      await arrive();
      assert.equal(await p.has('Nobody came. Leave'), false, 'the driver may leave before ten minutes have passed');
      await p.tap('Skip ahead');
      await p.tap('Nobody came. Leave');
      await p.see('drive-leave', /^Leave without/);
      await p.tap('Yes, leave');
      await p.see('drive-left', 'You left the pickup');
      await p.tap('Stop for now');
      await p.tab('Earnings');
      await p.heading('Earnings').waitFor();
      assert.match(await p.allText(), /Earned so far \| \$0\.00/, 'cancelled rides earned something');
    },
  },
];
