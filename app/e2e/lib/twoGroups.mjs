// The test program for one journey, like src/main.ts of the town, but its neighbors are told what to answer: with this person
// there are three in the first group and the two others cannot tell, so a second group decides. By chance that is too rare.
// Runs in the folder town/ (see town.mjs).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const from = (file) => import(pathToFileURL(join(process.cwd(), 'src', `${file}.ts`)).href);
const [{ readPrograms }, { serve }, { createService }] = [await from('programs'), await from('server'), await from('service')];
const second = [0, 2500, 7500, 7500, 'cannot_tell'];
const script = {
  saysYes: (place, round) => round === 1 || (place >= 5 && place < 7),
  votes: (seat, round) => (round === 0 ? 'cannot_tell' : second[seat]),
  opens: () => true,
};
await serve(createService(readPrograms(), { script }), Number(process.argv[2]), process.env.TOWN_APP);
console.log('The town is running, with two groups of neighbors');
