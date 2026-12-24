import { beforeEach, describe, expect, it } from 'vitest';
import type { Sent } from '../../../town/protocol';
import { createBallots, type Alone } from '../../src/adapters/town/ballots';
import { NotGenuine, decodeRide } from '../../src/adapters/town/chain/accounts';
import { fromBase64, toBase64, type Address } from '../../src/adapters/town/chain/bytes';
import { decodePanel, panelAddress, sealOf } from '../../src/adapters/town/chain/jury';
import type { Instruction } from '../../src/adapters/town/chain/message';
import { JURY } from '../../src/adapters/town/chain/programs';
import type { TownEngine } from '../../src/adapters/town/engine';
import type { Link } from '../../src/adapters/town/link';
import { createNeighbor } from '../../src/adapters/town/neighbor';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN, freshWorld, type Case, type World } from '../../src/adapters/town/world';
import { memoryStorage } from '../sim/helpers';
import { rideData } from './fakeTown';
import recorded from '../../../town/examples/panels.json';

// What the phone does by itself for an answer, with an engine that says whatever the test wants. The accounts are recorded
// from the real programs; neighbor.test.ts has the same against a town.

const account = (step: keyof typeof recorded.steps, i: number) => { const { owner, data } = recorded.steps[step].accounts[i]!; return { owner, data: fromBase64(data) }; };
const ride = decodeRide(account('sealed', 0));
const panel = decodePanel(account('sealed', 1));
const me = panel.reviewers[1]!;
const salt = new Uint8Array(32).fill(7);
const SEALED = 596;
/** The panel with this person's own seal, and nobody's vote opened. */
const panelNow = ((): string => {
  const data = Uint8Array.from(account('seated', 1).data);
  data.set(sealOf(panelAddress(panel), 0, me, 2, salt), SEALED + 32);
  return toBase64(data);
})();
const over = toBase64(rideData({ ...ride, state: 'settled', settledAt: panel.sealBy - 60 }));
const answered = (id: string, change: Partial<Case> = {}): Case => ({
  id, round: 0, file: null, account: toBase64(account('seated', 0).data), ballot: { vote: 2, salt: toBase64(salt) }, left: false, announced: NOTHING_ANNOUNCED, ...NOTHING_DRAWN(), panels: [panelNow], ...change,
});

let world: World;
let storage: ReturnType<typeof memoryStorage>;
let sent: Instruction[];
let answer: Sent;
let chain: number; // what the town says the time is, in seconds
let ahead: number; // by how much this phone thinks it is later
let looks: number;
let onLook: () => void;
const kept = () => [...storage.data.keys()].length;

const phone = (who: Address = me, link: Partial<Link> = {}, alone: Alone = (_name, work) => work(), hearNow = async () => {}) => {
  const engine = {
    world: () => world, me: () => who, townOf: () => world.town, hearNow, chainNow: () => (chain + ahead) * 1000, told: () => chain, realNow: () => 0, offset: () => 0,
    change: (work: () => unknown) => work(), before: (work: () => Promise<unknown>) => work(),
    refresh: async () => { looks += 1; ahead = 0; onLook(); },
    once: async (build: (payer: Address) => Instruction) => { sent.push(build(recorded.payer)); return answer; },
  } as unknown as TownEngine;
  return createNeighbor(engine, link as Link, createBallots(storage, 'vote.', async () => {}), alone, () => salt, () => 'en');
};

beforeEach(async () => {
  world = { ...freshWorld({ revision: 1, by: 'a', life: 'x' }), cases: [answered(ride.rider)] };
  storage = memoryStorage();
  await createBallots(storage, 'vote.', async () => {}).keep(panelAddress(panel), me, 2, salt);
  sent = [];
  answer = { sent: 'done' };
  [chain, ahead, looks, onLook] = [panel.sealBy, 0, 0, () => {}];
});

describe('opening the vote', () => {
  it('goes by the time the town has said, not by the time this phone works out from it', async () => {
    [chain, ahead] = [panel.sealBy - 5, 6];
    await phone().work();
    expect([looks, sent.length]).toEqual([1, 0]); // it has asked again, and it is not time yet
    [ahead, onLook] = [6, () => { chain = panel.sealBy; }];
    await phone().work();
    expect(sent).toHaveLength(1);
  });

  it('that comes too early for the program means that the town was wrong about the time: it says so and sends nothing more', async () => {
    answer = { sent: 'refused', program: JURY, error: 6005 };
    const s = phone();
    await expect(s.work()).rejects.toBeInstanceOf(NotGenuine);
    expect(sent).toHaveLength(1);
    expect(world.cases[0]!.tooEarly).toBe(true);
    expect(kept()).toBe(1);
  });

  it('is only refused if another program or another error says so', async () => {
    for (const other of [{ program: JURY, error: 6004 }, { program: recorded.payer, error: 6005 }]) {
      answer = { sent: 'refused', ...other };
      await phone().work();
      expect(world.cases[0]!.tooEarly).toBeUndefined();
    }
  });
});

describe('looking for another case', () => {
  /** Does the phone ask, with so many answered cases? All have the panel of the recording. */
  async function asks(who: Address, answers: number, at: number): Promise<boolean> {
    world = {
      ...world, me: { onboarded: true } as World['me'], town: { number: 1, neighborsCanDecide: true } as World['town'],
      cases: Array.from({ length: answers }, (_, i) => answered(`case-${i}`)),
    };
    chain = at;
    let asked = false;
    await phone(who, { ask: (async () => { asked = true; return { draws: 0, ride: null, nextAt: null, why: null }; }) as Link['ask'] }).work();
    return asked;
  }
  const noSeat = panel.invited.find((who) => who !== null && !panel.reviewers.includes(who))!;

  it('stops at six in which this person has a seat', async () => {
    expect(await asks(me, 5, panel.claimBy + 60)).toBe(true);
    expect(await asks(me, 6, panel.claimBy + 60)).toBe(false);
  });

  it('does not count those in which they got none, nor those whose last deadline is over, as in the program', async () => {
    expect(await asks(noSeat, 6, panel.claimBy + 60)).toBe(true);
    expect(await asks(me, 6, panel.openBy)).toBe(true);
  });

  it('is done by one tab after the other, and the second one hears first what the first has found', async () => {
    const unanswered = (id: string) => answered(id, { ballot: null });
    world = { ...world, me: { onboarded: true } as World['me'], town: { number: 1, neighborsCanDecide: true } as World['town'], cases: [unanswered('first')] };
    const found: string[] = [];
    const link = { ask: (async () => { await Promise.resolve(); found.push(`found-${found.length}`); return { draws: 1, ride: found.at(-1)!, nextAt: null, why: null }; }) as Link['ask'] };
    const news = async () => { world.cases = [unanswered('first'), ...found.map(unanswered)]; };
    let last: Promise<unknown> = Promise.resolve();
    const alone: Alone = (_name, work) => { const mine = last.then(work); last = mine; return mine; };
    await Promise.all([phone(me, link, alone, news).work(), phone(me, link, alone, news).work()]);
    expect(found).toEqual(['found-0']);
  });
});

describe('an answer that was sealed', () => {
  const ended = (change: Partial<Case> = {}) => answered(ride.rider, { account: over, announced: { ...NOTHING_ANNOUNCED, settled: { how: 'concession', by: 'driver', riderCents: 1, driverCents: 0, at: 0 } }, ...change });

  it('stays on the phone when the ride is said to be over, until the time for opening is over and the end was seen again', async () => {
    world.cases = [ended()];
    chain = panel.openBy - 1;
    await phone().work();
    expect([kept(), looks]).toEqual([1, 0]);
    chain = panel.openBy;
    await phone().work();
    expect([kept(), looks]).toEqual([1, 1]); // looked, and it was not there as before
    onLook = () => { world.cases[0]!.closed = true; };
    await phone().work();
    expect(kept()).toBe(0);
  });

  it('is not tidied away while it waits, however many there are, nor before the end is certain', async () => {
    const many = (change: Partial<Case>) => Array.from({ length: 14 }, (_, i) => answered(`case-${i}`, change));
    chain = panel.sealBy - 60;
    for (const [change, left] of [[{}, 14], [{ ...ended(), id: undefined }, 14], [{ ...ended(), id: undefined, closed: true }, 10]] as [Partial<Case>, number][]) {
      world.cases = many({}).map((c) => ({ ...c, ...change, id: c.id }));
      await phone().work();
      expect(world.cases).toHaveLength(left);
    }
  });
});
