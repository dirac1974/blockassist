import { ON_THE_WAY, HERE, readCode } from '../lib/ways.mjs';

export default [
  {
    name: 'First ride home with the keyboard only',
    async go(run) {
      const p = await run.person({ way: 'wide' });
      await p.open('/');
      await p.pressOn('Continue in English');
      await p.heading('What is your cell phone number?').waitFor();
      await p.tabTo('Cell phone number', 'textbox');
      await p.page.keyboard.type('7025550134');
      await p.page.keyboard.press('Enter');
      await p.heading('Type your code').waitFor();
      await p.tabTo('Your code', 'textbox');
      await p.page.keyboard.type(await readCode(p));
      await p.page.keyboard.press('Enter');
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
      for (const heading of [ON_THE_WAY, HERE, 'On the way home', 'You have arrived.']) {
        if (!(await p.heading(heading).count())) await p.pressOn('Skip ahead'); // with the town the ride also goes on by itself
        await p.heading(heading).waitFor();
      }
      await p.pressOn('All good, pay the driver');
      await p.heading('Thank you, Ana').waitFor();
    },
  },
];
