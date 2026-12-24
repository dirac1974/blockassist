import assert from 'node:assert/strict';
import { bookHome, moveIn, rideHome } from '../lib/ways.mjs';

export default [
  {
    name: 'Start over clears everything but the language',
    async go(run) {
      const p = await run.person();
      await moveIn(p, { name: 'Zoraida' });
      await p.open('/me/people');
      await p.tap('Add a person');
      await p.write('Name', 'Filiberto');
      await p.write('Cell phone number', '702 555 0134');
      await p.tap('Save this person');
      await p.control('Add a person').waitFor();
      await p.open('/me/places');
      await p.see('places-list', 'My places');
      await p.tap('Add a place');
      await p.see('places-add', 'Which place?');
      await p.write('Street address or place', 'Peppermill');
      await p.tap(/^Peppermill/);
      await p.see('places-name', 'What do you call it?');
      await p.write('Name for this place', 'Pancakes');
      await p.tap('Save this place');
      await p.control('Add a place').waitFor();
      await p.reads('Pancakes');
      await p.open('/ride');
      const id = await rideHome(p);
      await p.tap('Something went wrong');
      await p.tap('No, everyone is all right');
      await p.tap('The driver was rude');
      await p.tap('Half back', 'radio');
      await p.tap('Next');
      await p.write(/^Your words/, 'He would not stop singing.');
      await p.open('/ride'); // the report stays half finished, and so does the next trip
      await p.tap(/^Pancakes/);
      await p.heading('Pick you up here?').waitFor();

      await p.open('/me');
      await p.see('me', 'Zoraida');
      await p.tap('Start over');
      await p.see('start-over', 'Erase everything and start over?');
      await p.tap('Keep everything');
      await p.heading('Zoraida').waitFor();
      await p.tap('Start over');
      await p.tap('Yes, erase it all');
      await p.heading('A ride at one fixed price.').waitFor();

      const kept = () => p.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      for (const when of ['right away', 'after a reload']) {
        const left = await kept();
        for (const trace of ['5550134', 'Zoraida', 'Filiberto', 'Pancakes', 'Peppermill', 'singing', id]) assert.ok(!left.includes(trace), `"${trace}" is still on the phone ${when}: ...${left.slice(Math.max(0, left.indexOf(trace) - 80), left.indexOf(trace) + 60)}...`);
        await p.page.reload();
        await p.heading('A ride at one fixed price.').waitFor();
      }
      await moveIn(p, { name: 'Bea' });
      await p.tab('My rides');
      await p.reads('No rides yet');
      await p.inspect('my-rides-empty');
      await p.tab('Me');
      await p.heading('Bea').waitFor();
      await p.reads('Who you may want to text');
      await p.open(`/receipt/${id}`);
      await p.reads('We cannot find this ride');
      await p.open('/ride');
      await bookHome(p);
    },
  },
];
