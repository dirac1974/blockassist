import { expect, it } from 'vitest';
import type { VoteChoice } from '@blockassist/core';
import { createLink } from '../../src/adapters/town/link';
import { begun, skipUntil, until } from './phone';

// A neighbor whose group cannot decide, on the real programs. The town of the other tests leaves that to chance, about once
// in a hundred times; this one runs here and has its neighbors told what to answer. It needs what a running town needs.

interface Script { saysYes(place: number, round: number): boolean; votes(seat: number, round: number): VoteChoice | null; opens(): boolean }
interface Service { ask(question: unknown): Promise<unknown>; stop(): Promise<void> }

/** Two others say yes in the first group, so with this person there are three. In the second group everybody does. */
async function townWhere(votes: Script['votes']): Promise<Service> {
  const from = (file: string): string => new URL(`../../../town/src/${file}.ts`, import.meta.url).href; // the types of the town are not those of a browser
  const [{ createService }, { readPrograms }] = await Promise.all([import(/* @vite-ignore */ from('service')), import(/* @vite-ignore */ from('programs'))]);
  return createService(readPrograms(), { script: { saysYes: (place, round) => round === 1 || (place >= 5 && place < 7), votes, opens: () => true } satisfies Script }) as Service;
}

it.skipIf(!process.env.TOWN_URL).each<[string, (VoteChoice | null)[], VoteChoice[]]>([
  ['another group decides', [0, 5000, 7500, 7500, null], [0, 5000, 7500, 7500]], // one of them says the same as this person
  ['nobody can decide', Array<VoteChoice>(5).fill('cannot_tell'), expect.arrayContaining(['cannot_tell'])],
])('says that the group of this person could not decide when %s', { timeout: 120_000 }, async (_what, second, votes) => {
  const service = await townWhere((seat, round) => (round === 0 ? 'cannot_tell' : second[seat]!));
  try {
    for (let person = 0; person < 12; person += 1) {
      const link = createLink('http://localhost/town', async (_to, init) => {
        const answer = JSON.stringify(await service.ask(JSON.parse(init.body)));
        return { json: async () => JSON.parse(answer) as unknown };
      });
      const s = await begun({ link });
      try {
        const unanswered = () => s.review.cases().find((c) => c.myVote === null && !c.result);
        for (let i = 0; i < 8 && !(await until(unanswered, 2500).catch(() => null)); i += 1) s.practice!.skipToNextDeadline(null);
        const { id } = unanswered()!;
        const find = () => s.review.cases().find((c) => c.id === id)!;
        await s.review.vote(id, 5000, null);
        const seats = [find().seat];
        s.network.subscribe(() => { const { seat } = find(); if (seat !== seats.at(-1)) seats.push(seat); });
        for (let i = 0; i < 14 && !find().result; i += 1) {
          const before = JSON.stringify(find());
          await skipUntil(s, id, () => JSON.stringify(find()) !== before);
        }
        if (seats.includes('not_needed')) continue; // the lot gave the third seat to nobody
        expect(seats).toEqual(['waiting', 'seated', 'group_undecided']);
        if (find().result!.votes.length === 0) continue; // drawn so late that there was no time for a second group
        expect(find()).toMatchObject({ seat: 'group_undecided', myVote: 5000, result: { votes } });
        expect(s.town.trouble()).toBeNull();
        return;
      } finally {
        s.stop();
      }
    }
    throw new Error('never one of the group');
  } finally {
    await service.stop();
  }
});
