import { describe, expect, it } from 'vitest';
import { RULES, refundFor } from '@blockassist/core';
import { NotGenuine, decodeRide, type RawAccount } from '../../src/adapters/town/chain/accounts';
import { addressOf, fromBase64, toBase64, type Address } from '../../src/adapters/town/chain/bytes';
import {
  JURY_CONFIG, claimSeat, commitVote, decodePanel, decodePool, openVote, panelAddress, poolAddress, sealOf, type ChainPanel,
} from '../../src/adapters/town/chain/jury';
import type { Instruction } from '../../src/adapters/town/chain/message';
import { WrongDraw, beaconAt, checkDecision, checkLater, checkPanel, decided, mayOpen, panelView, repeatDraw, roundOf, votesOf, type Lists } from '../../src/adapters/town/panels';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN } from '../../src/adapters/town/world';
import idl from '../../../contracts/idl/jury.json';
import vectors from '../../../contracts/programs/jury/src/vote-vectors.json';
import recorded from '../../../town/examples/panels.json';

// A ride that neighbors were asked about twice, as the real programs and real drand numbers made it.
type Step = keyof typeof recorded.steps;
const STEPS = Object.keys(recorded.steps) as Step[];
const accountsAt = (step: Step): (RawAccount | null)[] => recorded.steps[step].accounts.map((a) => a && { owner: a.owner, data: fromBase64(a.data) });
const at = (step: Step) => {
  const [ride, first, second, pool] = accountsAt(step);
  return { ride: decodeRide(ride!), first: first ? decodePanel(first) : null, second: second ? decodePanel(second) : null, pool: decodePool(pool!), now: recorded.steps[step].clock.now };
};
const [id, firstKey, secondKey, poolKey] = recorded.keys as [Address, Address, Address, Address];
const numbers = recorded.drawn.map((d) => fromBase64(d.signature)) as [Uint8Array, Uint8Array];
const lists = (change: Partial<Lists> = {}): Lists => ({ posted: 1, used: at('drawn').pool, next: null, ...change });
const drawn = (step: Step) => ({ ...NOTHING_DRAWN(), panels: accountsAt(step).slice(1, 3).flatMap((a) => (a ? [toBase64(a.data)] : [])) });
const view = (step: Step) => { const { ride, now } = at(step); return panelView(ride, drawn(step), now, ''); };

describe('the panel on the chain', () => {
  it('has the address that follows from the ride, the report and the round', () => {
    const { ride } = at('opened');
    expect([0, 1].map((round) => panelAddress({ ride: id, disputedAt: ride.disputedAt!, round: round as 0 | 1 }))).toEqual([firstKey, secondKey]);
    expect(poolAddress(0)).toBe(poolKey);
  });

  it.each(STEPS)('is read and makes sense: %s', (step) => {
    const { first, second } = at(step);
    checkPanel(first!, id, 0);
    if (second) checkPanel(second, id, 1);
  });

  it('is not taken from another program, cut short or with a vote there is not', () => {
    const { owner, data } = accountsAt('opened')[1]!;
    expect(() => decodePanel({ owner: id, data })).toThrow(NotGenuine);
    expect(() => decodePanel({ owner, data: data.slice(0, 300) })).toThrow(NotGenuine);
    expect(() => decodePanel(accountsAt('opened')[0]!)).toThrow(NotGenuine);
    expect(() => decodePool({ owner, data })).toThrow(NotGenuine);
  });

  it('keeps its past', () => {
    for (const [i, step] of STEPS.entries()) if (i > 0) checkLater(at(STEPS[i - 1]!).first!, at(step).first!);
    const before = at('failed').first!;
    const changes: Partial<ChainPanel>[] = [
      { beacon: before.beacon + 1 }, { invited: [...before.invited].reverse() }, { openBy: before.openBy + 1 }, { claimed: before.claimed.map(() => false) },
      { reviewers: before.reviewers.map(() => null) }, { sealed: before.sealed.map(() => null) }, { votes: before.votes.map((v) => (v === null ? null : (v + 1) % 5)) },
    ];
    for (const change of changes) expect(() => checkLater(before, { ...before, ...change })).toThrow(NotGenuine);
  });

  it('gives seats only as the order of the draw says, and has votes only from people with a seat', () => {
    const { first } = at('failed');
    const fine = first!;
    const changes: Partial<ChainPanel>[] = [
      { reviewers: [...fine.reviewers].reverse() }, { claimed: fine.claimed.map((yes, i) => yes && i > 0) }, { ride: firstKey }, { round: 1 },
      { sealed: fine.sealed.map(() => null) },
    ];
    for (const change of changes) expect(() => checkPanel({ ...fine, ...change }, id, 0)).toThrow(NotGenuine);
  });
});

describe('repeating the draw', () => {
  const { ride, first, second } = at('opened');

  it('gives the ten people the program has drawn, in both rounds', () => {
    repeatDraw(first!, null, ride, numbers[0], lists());
    repeatDraw(second!, first!, ride, numbers[1], lists());
    expect(first!.invited.filter((who) => second!.invited.includes(who) && who !== null)).toEqual([]);
  });

  it('refuses a draw that is not the one', () => {
    const wrong: (() => void)[] = [
      () => repeatDraw(first!, null, ride, numbers[1], lists()), // another number
      () => repeatDraw(first!, null, ride, numbers[0].slice(0, 63), lists()),
      () => repeatDraw({ ...first!, invited: first!.invited.map((who, i) => (i === 3 ? ride.rider : who)) }, null, ride, numbers[0], lists()),
      () => repeatDraw({ ...first!, invited: [first!.invited[1]!, first!.invited[0]!, ...first!.invited.slice(2)] }, null, ride, numbers[0], lists()),
      () => repeatDraw({ ...first!, fifthSeat: first!.fifthSeat === 'rider' ? 'driver' : 'rider' }, null, ride, numbers[0], lists()),
      () => repeatDraw({ ...first!, beacon: first!.beacon + 1 }, null, ride, numbers[0], lists()), // a later number, picked by somebody
      () => repeatDraw({ ...second!, beacon: second!.beacon + 1 }, first!, ride, numbers[1], lists()),
      () => repeatDraw(second!, null, ride, numbers[1], lists()),
      () => repeatDraw(first!, null, { ...ride, disputedAt: ride.disputedAt! + 1 }, numbers[0], lists()), // right in itself, for a report at another time
      () => repeatDraw({ ...first!, openBy: first!.openBy - 60 }, null, ride, numbers[0], lists()),
      () => repeatDraw({ ...first!, sealBy: first!.sealBy - 3600 }, null, ride, numbers[0], lists()), // votes opened earlier than anybody expects
      () => repeatDraw(first!, null, { ...ride, payer: first!.invited[0]! }, numbers[0], lists()), // whoever paid for the ride is never asked
      () => repeatDraw({ ...second!, openBy: second!.openBy - 60 }, first!, ride, numbers[1], lists()),
    ];
    for (const draw of wrong) expect(draw).toThrow(WrongDraw);
    expect(() => repeatDraw(first!, null, ride, numbers[0].slice(0, 63), lists())).toThrow('No number');
    expect(() => repeatDraw({ ...first!, redrawBeacon: first!.redrawBeacon! + 1 }, null, ride, numbers[0], lists())).toThrow('Another number for the second draw');
  });

  it('refuses a panel that says it was drawn before its time, because its votes would be opened too early', () => {
    const { claimBy, sealBy, openBy, redrawBeacon } = first!;
    const least = ride.disputedAt! + (25 + RULES.clocks.panelSeating / 3600) * 3600;
    const at = (start: number): ChainPanel => ({ ...first!, claimBy: start, sealBy: start + sealBy - claimBy, openBy: start + openBy - claimBy, redrawBeacon: beaconAt(start + openBy - claimBy + RULES.panel.redrawAfter) });
    expect(at(claimBy).redrawBeacon).toBe(redrawBeacon);
    repeatDraw(at(least), null, ride, numbers[0], lists());
    expect(() => repeatDraw(at(least - 1), null, ride, numbers[0], lists())).toThrow('Drawn before its time');
    const again = first!.openBy + RULES.panel.redrawAfter + RULES.clocks.panelSeating;
    const later = (start: number): ChainPanel => ({ ...second!, claimBy: start, sealBy: start + sealBy - claimBy, openBy: start + openBy - claimBy });
    repeatDraw(later(again), first!, ride, numbers[1], lists());
    expect(() => repeatDraw(later(again - 1), first!, ride, numbers[1], lists())).toThrow('Drawn before its time');
  });

  it('refuses other lists than those that were public three days before the booking', () => {
    const { used } = lists();
    const strangers = { ...used, riders: used.riders.map((_, i) => addressOf(new Uint8Array(32).fill(i + 1))) };
    const wrong: Partial<Lists>[] = [
      { used: strangers }, { used: { ...used, epoch: 1 } }, { used: { ...used, postedAt: null } }, { used: { ...used, postedAt: ride.bookedAt - 72 * 3600 + 1 } },
      { used: { ...used, riders: used.riders.slice(0, RULES.panel.minList - 1) } },
      { posted: 0 }, { posted: 2 }, { posted: 2, next: { ...used, epoch: 1 } }, // newer lists were in force
    ];
    for (const change of wrong) expect(() => repeatDraw(first!, null, ride, numbers[0], lists(change))).toThrow(WrongDraw);
    expect(() => repeatDraw(first!, null, ride, numbers[0], lists({ posted: 2, used: { ...used, epoch: 1 } }))).toThrow('not public in time'); // the last ones, but not those of the panel
    expect(() => repeatDraw(first!, null, ride, numbers[0], lists({ used: { ...used, riders: used.riders.slice(0, RULES.panel.minList - 1) } }))).toThrow('too short');
    repeatDraw(first!, null, ride, numbers[0], lists({ posted: 2, next: { ...used, epoch: 1, postedAt: ride.bookedAt } })); // newer, but not for this ride
  });

  it('knows which public number comes out when', () => {
    expect([0, 1_727_521_075, 1_727_521_076, 1_727_521_078, 1_727_521_079].map(beaconAt)).toEqual([1, 1, 2, 2, 3]);
  });
});

describe('what the two people see', () => {
  it('goes from the first ten over the second to the decision', () => {
    expect(STEPS.map((step) => { const { round, phase, seats } = view(step); return `${step}: ${round} ${phase} ${seats.length}`; })).toMatchInlineSnapshot(`
      [
        "drawn: 0 seating 0",
        "seated: 0 voting 5",
        "sealed: 0 voting 5",
        "failed: 1 waiting 0",
        "drawn_again: 1 seating 0",
        "seated_again: 1 voting 5",
        "sealed_again: 1 voting 5",
        "opened: 1 closed 5",
      ]
    `);
  });

  it('says when each part ends, and nothing about who the neighbors are or what they think', () => {
    const { ride, first } = at('seated');
    expect(view('drawn').phaseEndsAt).toBe(first!.claimBy * 1000);
    expect(view('seated').phaseEndsAt).toBe(first!.openBy * 1000);
    expect(view('failed').phaseEndsAt).toBeLessThan((first!.openBy + 3600 + 4) * 1000);
    expect(panelView(ride, NOTHING_DRAWN(), 0, '')).toEqual({ round: 0, phase: 'waiting', phaseEndsAt: (ride.disputedAt! + 25 * 3600) * 1000, seats: [] });
    expect(panelView(ride, { ...NOTHING_DRAWN(), noDraw: 'offline' }, 0, '')).toEqual({ round: 0, phase: 'failed', phaseEndsAt: (ride.disputedAt! + 7 * 86_400) * 1000, seats: [] });
    for (const step of STEPS) for (const seat of view(step).seats) expect(seat).toMatchObject({ reviewerId: expect.stringMatching(/^seat-\d$/), vote: null, reason: null });
  });

  it('counts the middle answer once enough neighbors could tell', () => {
    expect(votesOf(drawn('opened'))).toEqual([0, 2500, 5000, 7500, 'cannot_tell']);
    expect(decided(drawn('opened'))).toBe(3750);
    expect(decided(drawn('failed'))).toBeNull();
  });

  it('says that nobody else could be drawn only after a first group', () => {
    const { ride, first, now } = at('failed');
    const none = { ...drawn('failed'), noDraw: 'too_late' as const };
    expect(panelView(ride, none, now, '')).toMatchObject({ round: 0, phase: 'failed', noOthers: true });
    expect(panelView(ride, { ...NOTHING_DRAWN(), noDraw: 'too_late' }, now, '')).not.toHaveProperty('noOthers');
    expect(panelView(ride, drawn('failed'), now, '')).not.toHaveProperty('noOthers'); // a second group may still come
    const over = (settledAt: number) => ({ ...ride, state: 'settled' as const, settledAt });
    expect(panelView(over(first!.openBy + 86_400), none, now, '')).toMatchObject({ round: 0, phase: 'closed', noOthers: true });
    expect(panelView(over(first!.sealBy - 60), { ...drawn('seated') }, now, '')).not.toHaveProperty('noOthers'); // one gave in while they voted
  });

  it('takes a decision only if it is the middle answer, and the fixed rule only in its time', () => {
    const { ride } = at('opened');
    const { panels } = drawn('opened');
    const settled = (how: 'panel' | 'fallback', riderCents: number) => ({ ...NOTHING_ANNOUNCED, settled: { how, by: null, riderCents, driverCents: ride.fareCents - riderCents, at: 0 } });
    const right = refundFor(ride.fareCents, 3750);
    checkDecision(ride, settled('panel', right), panels);
    for (const other of [right - 1, right + 1, refundFor(ride.fareCents, 2500), refundFor(ride.fareCents, 5000)]) expect(() => checkDecision(ride, settled('panel', other), panels), String(other)).toThrow(NotGenuine);
    expect(() => checkDecision(ride, settled('panel', right), drawn('failed').panels)).toThrow(NotGenuine);
    const end = ride.disputedAt! + RULES.clocks.disputeDeadline;
    checkDecision({ ...ride, settledAt: end }, settled('fallback', 0), panels);
    expect(() => checkDecision({ ...ride, settledAt: end - 1 }, settled('fallback', 0), panels)).toThrow('Too early');
  });

  it('lets votes be opened only when all are sealed or the time for that is over', () => {
    const { first } = at('seated');
    const seal = new Uint8Array(32).fill(1);
    expect(mayOpen(first!, first!.sealBy - 1)).toBe(false);
    expect(mayOpen(first!, first!.sealBy)).toBe(true);
    expect(mayOpen({ ...first!, sealed: first!.reviewers.map((who) => (who === null ? null : seal)) }, first!.claimBy)).toBe(true);
    expect(mayOpen({ ...first!, reviewers: first!.reviewers.map(() => null) }, first!.sealBy)).toBe(false);
  });

  it('knows when a group can no longer decide', () => {
    const { first } = at('drawn');
    expect(roundOf({ ...first!, claimed: first!.claimed.map((_, i) => i < 2) }, first!.claimBy - 1)).toBe('seating');
    expect(roundOf({ ...first!, claimed: first!.claimed.map((_, i) => i < 2) }, first!.claimBy)).toBe('failed');
    expect(roundOf({ ...first!, claimed: first!.claimed.map((_, i) => i < 3) }, first!.claimBy)).toBe('seating');
    const seated = at('seated').first!;
    expect(roundOf(seated, seated.sealBy - 1)).toBe('voting');
    expect(roundOf(seated, seated.sealBy)).toBe('failed'); // nobody has answered
  });
});

describe('the calls of a neighbor', () => {
  const me = recorded.me, payer = recorded.payer;
  const panel = at('drawn').first!;
  const seal = new Uint8Array(32).fill(5), salt = new Uint8Array(32).fill(6);

  it.each([
    ['claim_seat', claimSeat(payer, me, panel), [payer, me, JURY_CONFIG, firstKey], []],
    ['commit_vote', commitVote(me, panel, seal), [me, JURY_CONFIG, firstKey], [...seal]],
    ['open_vote', openVote(me, panel, 3, 5, salt), [me, firstKey], [3, 5, ...salt]],
  ] as [string, Instruction, Address[], number[]][])('%s has the accounts, the mark and the values of the IDL', (name, made, first, args) => {
    const known = idl.instructions.find((i) => i.name === name)!;
    expect(made.program).toBe(idl.address);
    expect([...made.data]).toEqual([...known.discriminator, ...args]);
    expect(made.accounts.map((a) => [a.signs, a.changes])).toEqual(known.accounts.map((a: { signer?: boolean; writable?: boolean }) => [!!a.signer, !!a.writable]));
    expect(made.accounts.slice(0, first.length).map((a) => a.address)).toEqual(first);
    known.accounts.forEach((a, i) => { if ('address' in a) expect(made.accounts[i]!.address).toBe(a.address); });
  });

  it.each(vectors.cases)('seals a vote as the program does ($vote)', ({ panel: key, round, reviewer, vote, salt: hex, commitment }) => {
    expect(Buffer.from(sealOf(key, round, reviewer, vote, Buffer.from(hex, 'hex'))).toString('hex')).toBe(commitment);
  });

  it('seals nothing that is not a vote', () => {
    expect(() => sealOf(firstKey, 0, me, 6, salt)).toThrow(RangeError);
    expect(() => sealOf(firstKey, 0, me, 1, salt.slice(1))).toThrow(RangeError);
  });
});
