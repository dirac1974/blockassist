import { expect, it } from 'vitest';
import { createBallots } from '../../src/adapters/town/ballots';
import { toBase64 } from '../../src/adapters/town/chain/bytes';
import { memoryStorage } from '../sim/helpers';
import { someone } from './fakeTown';

const [panel, me] = [someone('panel'), someone('me')];
const salt = new Uint8Array(32).fill(3);
const desk = (storage = memoryStorage()) => ({ storage, ballots: createBallots(storage, 'vote.', async () => {}) });

it('gives back the answer it was asked to keep, only to the one who gave it', async () => {
  const { ballots } = desk();
  const kept = await ballots.keep(panel, me, 3, salt);
  expect(kept).toEqual({ vote: 3, salt: toBase64(salt) });
  expect(await ballots.read(panel, me)).toEqual(kept);
  expect(await ballots.read(panel, someone('else'))).toBeNull();
});

it('refuses to go on when the phone did not keep it', async () => {
  const { storage, ballots } = desk();
  storage.setItem = async () => { throw new Error('full'); };
  await expect(ballots.keep(panel, me, 3, salt)).rejects.toMatchObject({ code: 'not_saved' });
});

it.each<[string, unknown]>([
  ['a short salt', { vote: 3, salt: toBase64(salt.slice(1)) }], ['a salt of zeros', { vote: 3, salt: toBase64(new Uint8Array(32)) }], ['no salt', { vote: 3 }],
  ['a vote that does not exist', { vote: 9, salt: toBase64(salt) }], ['nothing', null],
])('seals nothing with %s', async (_what, saved) => {
  const { storage, ballots } = desk();
  await storage.setItem(`vote.${panel}.${me}`, JSON.stringify(saved));
  expect(await ballots.read(panel, me)).toBeNull();
});
