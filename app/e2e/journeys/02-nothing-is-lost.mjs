import assert from 'node:assert/strict';
import { DECIDED, HERE, moveIn, nextRide, ON_THE_WAY, readCode, rideHome, skipTo, typeCode } from '../lib/ways.mjs';

export default [
  {
    name: 'A reload loses nothing, in every state of a ride',
    async go(run) {
      const p = await run.person();
      await p.open('/');
      await p.tap('Continue in English');
      await p.write('Cell phone number', '702 555 0134');
      await p.tap('Continue');
      await p.heading('Type your code').waitFor();
      await p.reloadsTheSame('waiting for the code');
      await typeCode(p, await readCode(p));
      await p.write('First name', 'Ana');
      await p.tap('Continue');
      await p.heading('What brings you here, Ana?').waitFor();
      await p.reloadsTheSame('first questions');
      await p.tap('I need rides');
      await p.tap('Skip for now');
      await p.tap('Start practicing');
      await nextRide(p, 'Dropped off too early');

      await p.tap(/^Home/);
      await p.heading('Pick you up here?').waitFor();
      await p.reloadsTheSame('pickup');
      await p.tap('Yes, pick me up here');
      await p.heading('Your ride home').waitFor();
      await p.reads('This price will not change.');
      await p.reloadsTheSame('price');
      await p.tap('Book this ride');
      await p.heading('Looking for a driver').waitFor();
      await p.reloadsTheSame('searching');
      const live = p.path();
      await skipTo(p, ON_THE_WAY);
      await p.reloadsTheSame('driver on the way');
      await p.open('/');
      await p.at(live);
      await skipTo(p, HERE);
      await p.reloadsTheSame('driver is here');
      await skipTo(p, 'On the way home');
      await p.reloadsTheSame('in the car');
      await skipTo(p, 'Your ride has ended.');
      await p.reloadsTheSame('ended');

      await p.tap('Something went wrong');
      await p.tap('No, everyone is all right');
      await p.tap('I was dropped at the wrong place');
      await p.tap('Half back', 'radio');
      await p.reloadsTheSame('choosing an amount');
      await p.tap('Next');
      await p.write(/^Your words/, 'He stopped two streets away.');
      await p.reloadsTheSame('writing');
      assert.equal(await p.page.getByRole('textbox').inputValue(), 'He stopped two streets away.', 'the words are gone after a reload');
      await p.tap('Next');
      await p.reloadsTheSame('checking the report');
      await p.tap(/^Send to/);
      await p.heading(/^Waiting for/).waitFor();
      await p.reloadsTheSame('working it out');
    },
  },
  {
    name: 'A reload loses nothing while neighbors decide',
    async go(run) {
      const p = await run.person();
      await moveIn(p);
      await nextRide(p, 'Dropped off too early');
      await rideHome(p, 'Your ride has ended.');
      await p.tap('Something went wrong');
      await p.tap('No, everyone is all right');
      await p.tap('I was dropped at the wrong place');
      await p.tap('Half back', 'radio');
      await p.tap('Next');
      await p.write(/^Your words/, 'He stopped two streets away.');
      await p.tap('Next');
      await p.tap(/^Send to/);
      await p.heading(/^Waiting for/).waitFor();
      await p.tap('Ask the neighbors to decide');
      await p.tap('Yes, ask the neighbors');
      await p.heading('Finding five neighbors').waitFor();
      await p.reloadsTheSame('finding neighbors');
      await skipTo(p, /^Your neighbors are deciding$|^A fixed rule settled it$/);
      await p.reloadsTheSame('neighbors deciding');
      if (await p.has('Skip ahead')) await skipTo(p, DECIDED);
      await p.reloadsTheSame('decided');
      await p.tap('See the receipt');
      await p.heading('Receipt').waitFor();
      await p.reloadsTheSame('receipt');
    },
  },
];
