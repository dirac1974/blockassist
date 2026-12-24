// RideBench with the jury program, posted lists and recorded drand beacons (not a spec file).
//
// The beacons are real: core/rules/draw-vectors.json `panel`. Every ride here is disputed at the
// second those beacons belong to, so the program runs its real signature check.

import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { BN } from '@coral-xyz/anchor';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { DAY, FARE, HOUR, RideBench, RideRef, fixedKeypair } from './ride-bench';
import { AnyProgram, pda } from './helpers';
import { Reference, referenceDraw } from './draw-reference';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const vectors = (path: string): any => JSON.parse(readFileSync(`${__dirname}/../../${path}`, 'utf8'));
const recorded = vectors('core/rules/draw-vectors.json').panel;
const beacon = (name: string) => ({
  time: recorded[name].time as number,
  round: recorded[name].round as string,
  signature: Buffer.from(recorded[name].signature, 'hex'),
});
export const FIRST = beacon('first');
export const REDRAW = beacon('redraw'); // if the first draw landed at FIRST.time
export const LAST = beacon('last');
export const DISPUTED_AT: number = recorded.disputedAt;
// Changed signatures of the beacon FIRST.
export const REJECTED: { round: string; signatures: { name: string; signature: string }[] } = vectors('contracts/drand/src/vectors.json').rejected;

export const SEATING = 12 * HOUR;
export const VOTING = 48 * HOUR;
export const OPENING = 6 * HOUR;
export const PUBLIC = 72 * HOUR;
// RideBench.rideIn() opens the dispute this long after booking.
export const BOOKED_AT = DISPUTED_AT - 367;
export const NO_KEY = PublicKey.default;
export const ELIGIBILITY = createHash('sha256').update('who may be a reviewer').digest();

export interface Sealed {
  seat: number;
  vote: number;
  salt: Buffer;
}

interface Draw {
  round?: number;
  signature?: Buffer;
  pool?: number;
  nextPool?: number | null;
  previous?: PublicKey | null;
  disputedAt?: number;
  payer?: Keypair;
  accounts?: Record<string, PublicKey>;
}

export const compare = (a: PublicKey, b: PublicKey): number => Buffer.compare(a.toBuffer(), b.toBuffer());
export const keysOf = (people: Keypair[]): PublicKey[] => people.map((kp) => kp.publicKey);
export const sorted = (keys: PublicKey[]): PublicKey[] => [...keys].sort(compare);
// Where the keys of newcomers sort in the list they join.
export const PLACES = ['anywhere', 'before all', 'after all'] as const;
export type Place = (typeof PLACES)[number];

export class JuryBench extends RideBench {
  readonly operator = fixedKeypair('operator');
  readonly approver = fixedKeypair('approver');
  jury!: AnyProgram;
  // The lists of pool 0. Unless start() gets others, both hold the ride's own people, who may never be
  // drawn, the admin and the operator, who may never claim, and `twice`.
  riders!: Keypair[];
  drivers!: Keypair[];
  readonly twice = fixedKeypair('twice');
  private people = new Map<string, Keypair>();

  async start(lists?: { riders: Keypair[]; drivers: Keypair[] }): Promise<void> {
    await super.start();
    this.jury = this.load('jury');
    this.writeJuryConfig(0, 0);
    const both = [this.rider, this.driver, this.payer, this.admin, this.operator, this.twice];
    this.riders = lists?.riders ?? this.newPeople(18, both);
    this.drivers = lists?.drivers ?? this.newPeople(14, both);
    for (const kp of [...this.riders, ...this.drivers]) this.people.set(kp.publicKey.toBase58(), kp);

    // When a ride is booked at BOOKED_AT, pool 1 has been public for one second less than 72 hours.
    await this.at(BOOKED_AT - PUBLIC + 1 - 7 * DAY);
    await this.publish(0, keysOf(this.riders), keysOf(this.drivers));
    await this.wait(7 * DAY);
    await this.publish(1, this.changed(keysOf(this.riders), 2, 2), this.changed(keysOf(this.drivers), 2, 2));
  }

  writeJuryConfig(poolsPosted = 2, oldestPool = 0, over: { operator?: PublicKey; admin?: PublicKey; approver?: PublicKey } = {}): void {
    const none = PublicKey.default.toBuffer();
    const admin = over.admin ?? this.admin.publicKey;
    const operator = over.operator ?? this.operator.publicKey;
    const approver = over.approver ?? this.approver.publicKey;
    const counters = [poolsPosted, oldestPool].map((n) => new BN(n).toArrayLike(Buffer, 'le', 8));
    const roles = [admin, operator, approver].flatMap((key) => [key.toBuffer(), none]);
    this.writeConfig(this.jury, 'JuryConfig', [...roles, ...counters]);
  }

  refusedByJury(call: Promise<unknown>, name: string): Promise<void> {
    return this.refused(call, name, this.jury);
  }

  // ---------------------------------------------------------------- lists

  // New people whose keys fit, and `also`, in the order of their keys.
  newPeople(count: number, also: Keypair[] = [], fits: (key: PublicKey) => boolean = () => true): Keypair[] {
    const one = (): Keypair => {
      for (;;) {
        const person = this.nextKeypair();
        if (fits(person.publicKey)) return person;
      }
    };
    return [...Array.from({ length: count }, one), ...also].sort((a, b) => compare(a.publicKey, b.publicKey));
  }

  // The first `leave` people go, and `join` new ones come.
  changed(keys: PublicKey[], leave: number, join: number, place: Place = 'anywhere'): PublicKey[] {
    const [first, last] = [keys[0], keys[keys.length - 1]];
    const fits = (key: PublicKey) => place === 'anywhere' || (place === 'before all' ? compare(key, first) < 0 : compare(key, last) > 0);
    return sorted([...keys.slice(leave), ...keysOf(this.newPeople(join, [], fits))]);
  }

  configAddress(): PublicKey {
    return this.address('config');
  }

  pool(epoch: number): PublicKey {
    return this.address('pool', new BN(epoch).toArrayLike(Buffer, 'le', 8));
  }

  private address(...seeds: (string | Buffer)[]): PublicKey {
    return PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === 'string' ? Buffer.from(s) : s)), this.jury.programId)[0];
  }

  async startPool(epoch: number, operator = this.operator): Promise<void> {
    const ix = await this.jury.methods
      .startPool()
      .accountsPartial({ payer: this.payer.publicKey, operator: operator.publicKey, pool: this.pool(epoch) })
      .instruction();
    await this.send([ix], this.payer, operator);
  }

  // The pool before, which a draft is compared with.
  before(epoch: number): PublicKey | null {
    return epoch === 0 ? null : this.pool(epoch - 1);
  }

  async addToPool(epoch: number, list: 'riders' | 'drivers', keys: PublicKey[], operator = this.operator, previous = this.before(epoch)): Promise<void> {
    const accounts = { payer: this.payer.publicKey, operator: operator.publicKey, pool: this.pool(epoch), previous };
    for (let i = 0; i < keys.length; i += 12) {
      const ix = await this.jury.methods.addToPool({ [list]: {} }, keys.slice(i, i + 12)).accountsPartial(accounts).instruction();
      await this.send([ix], this.payer, operator);
    }
  }

  async submitPool(epoch: number, operator = this.operator, previous = this.before(epoch)): Promise<{ units: number }> {
    const ix = await this.jury.methods
      .submitPool([...ELIGIBILITY])
      .accountsPartial({ operator: operator.publicKey, pool: this.pool(epoch), previous })
      .instruction();
    return this.measure([ix], operator);
  }

  // Written out here on purpose: the byte layout is part of the interface.
  content(epoch: number, riders: PublicKey[], drivers: PublicKey[], eligibility = ELIGIBILITY): Buffer {
    const numbers = [new BN(epoch).toArrayLike(Buffer, 'le', 8), ...[riders, drivers].map((l) => new BN(l.length).toArrayLike(Buffer, 'le', 4))];
    const keys = [...riders, ...drivers].map((key) => key.toBuffer());
    return createHash('sha256').update(Buffer.concat([Buffer.from('blockassist:pool:1'), ...numbers, eligibility, ...keys])).digest();
  }

  async approvePool(epoch: number, content: Buffer, approver = this.approver, previous = this.before(epoch)): Promise<void> {
    const ix = await this.jury.methods
      .approvePool([...content])
      .accountsPartial({ approver: approver.publicKey, pool: this.pool(epoch), previous })
      .instruction();
    await this.send([ix], approver);
  }

  async draft(epoch: number, riders: PublicKey[], drivers: PublicKey[]): Promise<void> {
    await this.startPool(epoch);
    await this.addToPool(epoch, 'riders', riders);
    await this.addToPool(epoch, 'drivers', drivers);
  }

  async publish(epoch: number, riders: PublicKey[], drivers: PublicKey[]): Promise<void> {
    await this.draft(epoch, riders, drivers);
    await this.submitPool(epoch);
    await this.approvePool(epoch, this.content(epoch, riders, drivers));
  }

  // As if it had never been written.
  async removePool(epoch: number): Promise<void> {
    if (await this.exists(this.pool(epoch))) this.remove(this.pool(epoch));
  }

  private remove(address: PublicKey): void {
    this.context.setAccount(address, { lamports: 0, data: Buffer.alloc(0), owner: SystemProgram.programId, executable: false });
  }

  async closePool(epoch: number, nextPool: number | null, signer = this.attacker, to = this.payer.publicKey): Promise<void> {
    const ix = await this.jury.methods
      .closePool()
      .accountsPartial({ signer: signer.publicKey, pool: this.pool(epoch), nextPool: nextPool === null ? null : this.pool(nextPool), payer: to })
      .instruction();
    await this.send([ix], signer);
  }

  // ---------------------------------------------------------------- drawing and seating

  panel(r: RideRef, round = 0, disputedAt = DISPUTED_AT): PublicKey {
    return this.address('panel', r.key.toBuffer(), new BN(disputedAt).toArrayLike(Buffer, 'le', 8), Buffer.from([round]));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fetchPanel(r: RideRef, round = 0, disputedAt = DISPUTED_AT): Promise<any> {
    return this.jury.account.panel.fetch(this.panel(r, round, disputedAt));
  }

  // Unless `roles`, a ride that invites neither the admin nor the operator, who could not claim.
  override rideRef(fare = FARE, accepts: (key: PublicKey) => boolean = () => true, roles = false): RideRef {
    const role = (key: PublicKey) => key.equals(this.admin.publicKey) || key.equals(this.operator.publicKey);
    const free = (key: PublicKey) => ![0, 1].some((round) => this.reference(key, round).invited.some(role));
    return super.rideRef(fare, (key) => accepts(key) && (roles || free(key)));
  }

  // A ride in the Panel state, disputed at DISPUTED_AT.
  async disputed(fare = FARE, ref = this.rideRef(fare)): Promise<RideRef> {
    await this.at(BOOKED_AT);
    return this.rideIn('panel', fare, ref);
  }

  async draw(r: RideRef, over: Draw = {}): Promise<{ units: number; bytes: number }> {
    const { round = 0, pool = 0, nextPool = 1, disputedAt = DISPUTED_AT, payer = this.payer } = over;
    const signature = over.signature ?? (round === 0 ? FIRST : REDRAW).signature;
    const previous = over.previous === undefined ? (round === 0 ? null : this.panel(r, round - 1, disputedAt)) : over.previous;
    const ix = await this.jury.methods
      .drawPanel(round, [...signature])
      .accountsPartial({
        payer: payer.publicKey,
        ride: r.key,
        pool: this.pool(pool),
        nextPool: nextPool === null ? null : this.pool(nextPool),
        previous,
        panel: this.panel(r, round, disputedAt),
        ...over.accounts,
      })
      .instruction();
    return this.measure([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ix], payer);
  }

  async drawn(fare = FARE, ref?: RideRef): Promise<RideRef> {
    const r = await this.disputed(fare, ref ?? this.rideRef(fare));
    await this.at(FIRST.time);
    await this.draw(r);
    return r;
  }

  reference(key: PublicKey, round = 0, disputedAt = DISPUTED_AT): Reference {
    const parties = [this.rider, this.driver, this.payer];
    const input = { ride: key, disputedAt, riders: keysOf(this.riders), drivers: keysOf(this.drivers) };
    const first = referenceDraw({ ...input, signature: FIRST.signature, round: 0, barred: keysOf(parties) });
    if (round === 0) return first;
    return referenceDraw({ ...input, signature: REDRAW.signature, round, barred: [...keysOf(parties), ...first.invited] });
  }

  // The ten invited, as people who can sign.
  invited(r: RideRef, round = 0): Keypair[] {
    return this.reference(r.key, round).invited.map((key) => this.people.get(key.toBase58())!);
  }

  claims(reviewer: PublicKey): PublicKey {
    return this.address('claims', reviewer.toBuffer());
  }

  async claim(panel: PublicKey, reviewer: Keypair): Promise<{ units: number }> {
    const ix = await this.jury.methods.claimSeat().accountsPartial({ payer: this.payer.publicKey, reviewer: reviewer.publicKey, panel }).instruction();
    return this.measure([ix], this.payer, reviewer);
  }

  // By a stranger.
  async release(panel: PublicKey, reviewer: PublicKey, ride: PublicKey): Promise<{ units: number }> {
    const accounts = { signer: this.attacker.publicKey, panel, ride, claims: this.claims(reviewer) };
    return this.measure([await this.jury.methods.releaseClaim().accountsPartial(accounts).instruction()], this.attacker);
  }

  async seatPanel(r: RideRef, round = 0): Promise<void> {
    const ix = await this.jury.methods.seatPanel().accountsPartial({ signer: this.attacker.publicKey, panel: this.panel(r, round) }).instruction();
    await this.send([ix], this.attacker);
  }

  // Seats the first three riders and the first two drivers; returns them by seat. Expects the panel to be just drawn.
  async seat(r: RideRef, round = 0): Promise<Keypair[]> {
    const invited = this.invited(r, round);
    const five = [0, 1, 5, 6, 2].map((i) => invited[i]);
    for (const reviewer of five) await this.claim(this.panel(r, round), reviewer);
    await this.wait(SEATING);
    await this.seatPanel(r, round);
    return five;
  }

  // Everybody lives through one dispute per test: claims are wiped, as if a month had passed.
  async forgetClaims(): Promise<void> {
    for (const kp of this.people.values()) {
      const record = this.claims(kp.publicKey);
      if (await this.exists(record)) this.remove(record);
    }
  }

  // ---------------------------------------------------------------- votes

  // Written out here on purpose: the byte layout is part of the interface.
  sealFor(panel: PublicKey, round: number, reviewer: PublicKey, vote: number, salt: Buffer): Buffer {
    const parts = [Buffer.from('blockassist:vote:1'), panel.toBuffer(), Buffer.from([round]), reviewer.toBuffer(), Buffer.from([vote]), salt];
    return createHash('sha256').update(Buffer.concat(parts)).digest();
  }

  async commit(panel: PublicKey, reviewer: Keypair, commitment: Buffer): Promise<void> {
    const ix = await this.jury.methods.commitVote([...commitment]).accountsPartial({ reviewer: reviewer.publicKey, panel }).instruction();
    await this.send([ix], reviewer);
  }

  // null: this seat does not vote.
  async castAll(panel: PublicKey, votes: (number | null)[], people: Keypair[], round = 0): Promise<Sealed[]> {
    const sealed: Sealed[] = [];
    for (const [seat, vote] of votes.entries()) {
      if (vote === null) continue;
      const salt = this.nextBytes();
      await this.commit(panel, people[seat], this.sealFor(panel, round, people[seat].publicKey, vote, salt));
      sealed.push({ seat, vote, salt });
    }
    return sealed;
  }

  // Opened by a stranger: knowing the salt is what counts.
  async openVote(panel: PublicKey, s: Sealed): Promise<void> {
    const ix = await this.jury.methods.openVote(s.seat, s.vote, [...s.salt]).accountsPartial({ signer: this.attacker.publicKey, panel }).instruction();
    await this.send([ix], this.attacker);
  }

  async finalize(r: RideRef, panel = this.panel(r)): Promise<void> {
    const ix = await this.jury.methods
      .finalizePanel()
      .accountsPartial({ signer: this.attacker.publicKey, ride: r.key, panel, ridesEventAuthority: pda.eventAuthority(this.rides.programId) })
      .instruction();
    await this.send([ix], this.attacker);
  }

  async closePanel(panel: PublicKey, ride: PublicKey, to = this.payer.publicKey): Promise<void> {
    const ix = await this.jury.methods.closePanel().accountsPartial({ signer: this.attacker.publicKey, panel, ride, payer: to }).instruction();
    await this.send([ix], this.attacker);
  }
}
