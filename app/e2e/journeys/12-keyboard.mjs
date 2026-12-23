import { ON_THE_WAY, HERE } from '../lib/ways.mjs';

export default [
  {
    name: 'First ride home with the keyboard only',
    async go(run) {
      const p = await run.person({ way: 'wide' });
      await p.open('/');
      await p.pressOn('Continue in English');
      await p.heading('What is your first name?').waitFor();
      await p.tabTo('First name', 'textbox');
      await p.page.keyboard.type('Ana');
      await p.pressOn('Continue');
      await p.pressOn('I need rides');
      await p.pressOn('Skip for now');
      await p.pressOn('Start practicing');
      await p.heading('Where to?').waitFor();
      await p.pressOn(/^Home/);
      await p.pressOn('Yes, pick me up here');
      await p.pressOn('Book this ride');
      await p.heading('Looking for a driver').waitFor();
      for (const heading of [ON_THE_WAY, HERE, 'On the way to Home', 'You have arrived.']) {
        await p.pressOn('Skip the wait');
        await p.heading(heading).waitFor();
      }
      await p.pressOn('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
    },
  },
];
