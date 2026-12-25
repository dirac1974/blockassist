import { expect, it } from 'vitest';
import type { VoteChoice } from '@blockassist/core';
import type { Calls } from '../../../town/protocol';
import { fromBase64 } from '../../src/adapters/town/chain/bytes';
import { decodePanel, panelAddress } from '../../src/adapters/town/chain/jury';
import { JURY } from '../../src/adapters/town/chain/programs';
import { chainRide } from '../../src/adapters/town/view';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink, type Link } from '../../src/adapters/town/link';
import type { World } from '../../src/adapters/town/world';
import { memoryStorage } from '../sim/helpers';
import { begun, skipUntil, until } from './phone';

// A neighbor whose group cannot decide, on the real programs. The town of the other tests leaves that to chance, about once
// in a hundred times; this one runs here and has its neighbors told what to answer. It needs what a running town needs.

interface Script { saysYes(place: number, round: number): boolean; votes(seat: number, round: number): VoteChoice | null; opens(): boolean }
interface Service { ask(question: unknown): Promise<unknown>; stop(): Promise<void> }

/** Two others say yes in the first group, so with this person there are three. In the second group everybody does
 * who may: nobody holds more seats at once than the program allows, and other problems wait here too. So it has three to five seats, or none. */
async function townWhere(votes: Script['votes'], saysYes: Script['saysYes'] = (place, round) => round === 1 || (place >= 5 && place < 7)): Promise<Service> {
  const from = (file: string): string => new URL(`../../../town/src/${file}.ts`, import.meta.url).href; // the types of the town are not those of a browser
  const [{ createService }, { readPrograms }] = await Promise.all([import(/* @vite-ignore */ from('service')), import(/* @vite-ignore */ from('programs'))]);
  return createService(readPrograms(), { script: { saysYes, votes, opens: () => true } satisfies Script }) as Service;
}

const linkTo = (service: Service): Link => createLink('http://localhost/town', async (_to, init) => {
  const answer = JSON.stringify(await service.ask(JSON.parse(init.body)));
  return { json: async () => JSON.parse(answer) as unknown };
});

it.skipIf(!process.env.TOWN_URL).each<[string, (VoteChoice | null)[], (seated: number) => number]>([
  ['another group decides', [0, 5000, 7500, 7500, null], (seated) => Math.min(seated, 4)], // one of them says the same as this person
  ['nobody can decide', Array<VoteChoice>(5).fill('cannot_tell'), (seated) => seated - 2], // it is over once fewer than three can still count
])('says that the group of this person could not decide when %s', { timeout: 120_000 }, async (_what, second, opened) => {
  const service = await townWhere((seat, round) => (round === 0 ? 'cannot_tell' : second[seat]!));
  try {
    for (let person = 0; person < 12; person += 1) {
      const link = linkTo(service);
      const storage = memoryStorage();
      const s = await begun({ link, storage });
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
        await s.saved();
        const { town, cases } = JSON.parse(storage.data.get(TOWN_KEY)!) as World;
        const saved = cases.find((c) => c.id === id)!;
        if (saved.round === 1) continue; // asked only for the second group
        if (seats.includes('not_needed')) continue; // the lot gave the third seat to nobody
        expect(seats).toEqual(['waiting', 'seated', 'group_undecided']);
        if (find().result!.votes.length === 0) { // no second group: no time for it, or fewer than three of the ten were free
          if (saved.panels.length === 1) expect(saved.noDraw).toBe('too_late');
          else expect(decodePanel({ owner: JURY, data: fromBase64(saved.panels[1]!) }).claimed.filter(Boolean).length).toBeLessThan(3);
          continue;
        }
        const { disputedAt } = chainRide(saved)!;
        const { accounts } = await link.ask('accounts', { town: town!.number, keys: [panelAddress({ ride: id, disputedAt: disputedAt!, round: 1 })] }) as Calls['accounts']['answer'];
        const seated = decodePanel({ owner: accounts[0]!.owner, data: fromBase64(accounts[0]!.data) }).reviewers.filter((who) => who !== null).length;
        expect(seated).toBeGreaterThanOrEqual(3);
        const votes = second.slice(0, opened(seated)); // none missing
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

// One neighbor never votes, so voting ends with its time: this phone opens its answer first, and the others a little later.
it.skipIf(!process.env.TOWN_URL)('shows something new after every tap on "Skip ahead", also when only this answer has been opened', { timeout: 120_000 }, async () => {
  const service = await townWhere((seat) => (seat === 0 ? null : 5000), (place) => [0, 1, 5, 6].includes(place));
  try {
    for (let person = 0; person < 12; person += 1) {
      const s = await begun({ link: linkTo(service) });
      try {
        const unanswered = () => s.review.cases().find((c) => c.myVote === null && !c.result);
        for (let i = 0; i < 8 && !(await until(unanswered, 2500).catch(() => null)); i += 1) s.practice!.skipToNextDeadline(null);
        const { id } = unanswered()!;
        const find = () => s.review.cases().find((c) => c.id === id)!;
        await s.review.vote(id, 5000, null);
        let openedAlone = false;
        s.network.subscribe(() => { const { seat, phoneMustSend, result } = find(); openedAlone ||= seat === 'seated' && !phoneMustSend && !result; });
        const shown = (): string => { const { seat, result } = find(); return JSON.stringify([seat, result]); }; // what the page of the case says
        for (let i = 0; i < 6 && !find().result; i += 1) {
          const before = shown();
          s.practice!.skipToNextDeadline(id);
          await until(() => shown() !== before, 6000); // the others open after ten seconds at the earliest, if nobody skips
        }
        expect(find().result).not.toBeNull();
        if (openedAlone) return;
      } finally {
        s.stop();
      }
    }
    throw new Error('never one of the group');
  } finally {
    await service.stop();
  }
});
