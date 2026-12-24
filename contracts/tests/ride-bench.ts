// Test bench for the rides program under solana-bankrun, where the clock can be moved
// (not a spec file).
//
// Every transaction goes through send(), which reports the numeric error code of the failing
// program, so a test can only pass on the exact refusal it names. check() proves after each test
// that no token appeared, vanished or reached the attacker.

import { BN, Idl, Program } from '@coral-xyz/anchor';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AuthorityType,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createFreezeAccountInstruction,
  createInitializeAccount3Instruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  createThawAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { BankrunProvider } from 'anchor-bankrun';
import { expect } from 'chai';
import { createHash } from 'crypto';
import { Clock, ProgramTestContext, startAnchor } from 'solana-bankrun';
import { AnyProgram, configAccount, configBump, pda } from './helpers';

// Keys, ids and salts are the same in every run, so that a red run means something and can be repeated.
// The keys are worth nothing: anybody can work them out.
const fixedBytes = (name: string): Buffer => createHash('sha256').update(`blockassist:test:${name}`).digest();
export const fixedKeypair = (name: string): Keypair => Keypair.fromSeed(fixedBytes(name));

export const MINUTE = 60;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const FARE = 14_200_000; // $14.20
const START_BALANCE = 10_000_000_000;

// Errors raised by the system program, the token program and Anchor.
const FRAMEWORK_ERRORS: Record<string, number> = {
  AlreadyInUse: 0,
  TokenAccountFrozen: 17,
  ConstraintSeeds: 2006,
  ConstraintAssociated: 2009,
  ConstraintTokenOwner: 2015,
  AccountOwnedByWrongProgram: 3007,
  AccountNotSigner: 3010,
};

class TxError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    logs: string[],
  ) {
    super(`${message}\n${logs.join('\n')}`);
  }
}

export interface RideRef {
  key: PublicKey;
  vault: PublicKey;
  id: Buffer;
  termsHash: Buffer;
  fare: number;
}

export type Side = 'rider' | 'driver';

export class RideBench {
  // The rider and the driver never own any SOL.
  readonly rider = fixedKeypair('rider');
  readonly driver = fixedKeypair('driver');
  // Pays the rent, like the app's sponsor would.
  readonly payer = fixedKeypair('payer');
  readonly attacker = fixedKeypair('attacker');
  // Config admin, fee payer, and the mint's authority.
  readonly admin = fixedKeypair('admin');
  context!: ProgramTestContext;
  rides!: AnyProgram;
  mint!: PublicKey;
  private nonce = 0;
  private series = 'bench';
  private made = 0;
  private idls: Idl[] = [];
  private minted = 0;
  private accounts = new Set<string>();

  async start(): Promise<void> {
    const wallet = ({ publicKey }: Keypair, lamports: number) => ({
      address: publicKey,
      info: { lamports, data: Buffer.alloc(0), owner: SystemProgram.programId, executable: false },
    });
    this.context = await startAnchor('', [], [wallet(this.payer, 5_000_000_000), wallet(this.admin, 1_000_000_000_000)]);
    this.rides = this.load('rides');
    this.mint = await this.createMint();
    for (const { publicKey } of [this.rider, this.driver, this.payer, this.attacker]) await this.fund(publicKey, START_BALANCE);
    this.writeRidesConfig(false);
  }

  load(name: string): AnyProgram {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const idl = require(`../target/idl/${name}.json`);
    this.idls.push(idl);
    return new Program(idl, new BankrunProvider(this.context)) as AnyProgram;
  }

  // Programs load without an upgrade authority under bankrun, so configs are written directly.
  writeConfig(program: AnyProgram, name: string, fields: Buffer[]): void {
    const id = program.programId;
    this.context.setAccount(pda.config(id), configAccount(name, [...fields, configBump(id)], id));
  }

  writeRidesConfig(paused: boolean): void {
    const none = PublicKey.default.toBuffer();
    this.writeConfig(this.rides, 'RidesConfig', [this.admin.publicKey.toBuffer(), none, this.mint.toBuffer(), Buffer.from([paused ? 1 : 0])]);
  }

  // Names what nextBytes() gives from here on. Never the same name twice in a bench: ids must differ.
  nameBytes(name: string): void {
    this.series = name;
    this.made = 0;
  }

  nextBytes(): Buffer {
    return fixedBytes(`${this.series} ${++this.made}`);
  }

  nextKeypair(): Keypair {
    return Keypair.fromSeed(this.nextBytes());
  }

  // ---------------------------------------------------------------- transactions and time

  async send(ixs: TransactionInstruction[], ...signers: Keypair[]): Promise<void> {
    await this.measure(ixs, ...signers);
  }

  // The same, with the compute units used and the size of the transaction.
  async measure(ixs: TransactionInstruction[], ...signers: Keypair[]): Promise<{ units: number; bytes: number }> {
    const banks = this.context.banksClient;
    const tx = new Transaction();
    // A different price each time: bankrun drops a transaction it has already seen.
    tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ++this.nonce }), ...ixs);
    tx.feePayer = this.admin.publicKey;
    tx.recentBlockhash = (await banks.getLatestBlockhash())![0];
    const unique = new Map([this.admin, ...signers].map((kp) => [kp.publicKey.toBase58(), kp]));
    tx.sign(...unique.values());
    const { result, meta } = await banks.tryProcessTransaction(tx);
    if (result === null) return { units: Number(meta!.computeUnitsConsumed), bytes: tx.serialize().length };
    const code = /custom program error: 0x([0-9a-f]+)/i.exec(result);
    throw new TxError(result, code ? parseInt(code[1], 16) : null, meta?.logMessages ?? []);
  }

  // Passes only if the call fails with exactly this error of `program`, Anchor or the token program.
  async refused(call: Promise<unknown>, name: string, program: AnyProgram = this.rides): Promise<void> {
    const idl = this.idls.find((i) => i.address === program.programId.toBase58())!;
    const code = idl.errors?.find((e) => e.name === name)?.code ?? FRAMEWORK_ERRORS[name];
    if (code === undefined) throw new Error(`unknown error name ${name}`);
    let error: unknown = null;
    try {
      await call;
    } catch (e) {
      error = e;
    }
    if (error === null) throw new Error(`expected ${name}, but the call succeeded`);
    if (!(error instanceof TxError)) throw error;
    expect(error.code, `expected ${name}, got: ${error.message}`).to.equal(code);
  }

  async now(): Promise<number> {
    return Number((await this.context.banksClient.getClock()).unixTimestamp);
  }

  async wait(seconds: number): Promise<void> {
    const c = await this.context.banksClient.getClock();
    this.context.setClock(new Clock(c.slot, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, c.unixTimestamp + BigInt(seconds)));
  }

  // Also backwards, so that every test can begin at the same moment.
  async at(time: number): Promise<void> {
    await this.wait(time - (await this.now()));
  }

  // ---------------------------------------------------------------- tokens

  async createMint(): Promise<PublicKey> {
    const mint = this.nextKeypair();
    const authority = this.admin.publicKey;
    await this.send([this.allocate(mint.publicKey, MINT_SIZE), createInitializeMint2Instruction(mint.publicKey, 6, authority, authority)], mint);
    return mint.publicKey;
  }

  private allocate(newAccountPubkey: PublicKey, space: number): TransactionInstruction {
    return SystemProgram.createAccount({
      fromPubkey: this.admin.publicKey,
      newAccountPubkey,
      space,
      lamports: 10_000_000,
      programId: TOKEN_PROGRAM_ID,
    });
  }

  ata(owner: PublicKey, mint = this.mint): PublicKey {
    return getAssociatedTokenAddressSync(mint, owner, true);
  }

  createAta(owner: PublicKey, mint = this.mint): Promise<void> {
    return this.send([createAssociatedTokenAccountIdempotentInstruction(this.admin.publicKey, this.ata(owner, mint), owner, mint)]);
  }

  async fund(owner: PublicKey, amount: number, mint = this.mint): Promise<void> {
    await this.createAta(owner, mint);
    await this.send([createMintToInstruction(mint, this.ata(owner, mint), this.admin.publicKey, amount)]);
    if (mint.equals(this.mint)) {
      this.minted += amount;
      this.accounts.add(this.ata(owner).toBase58());
    }
  }

  // A token account of `owner` that is not their ATA. Anyone can create one.
  async extraAccount(owner: PublicKey): Promise<PublicKey> {
    const account = this.nextKeypair();
    await this.send(
      [this.allocate(account.publicKey, ACCOUNT_SIZE), createInitializeAccount3Instruction(account.publicKey, this.mint, owner)],
      account,
    );
    this.accounts.add(account.publicKey.toBase58());
    return account.publicKey;
  }

  async balance(account: PublicKey): Promise<number> {
    const info = await this.context.banksClient.getAccount(account);
    return info ? Number(AccountLayout.decode(info.data).amount) : 0;
  }

  transfer(from: Keypair, to: PublicKey, amount: number): Promise<void> {
    return this.send([createTransferInstruction(this.ata(from.publicKey), to, from.publicKey, amount)], from);
  }

  async closeAta(owner: Keypair, moveTo: PublicKey): Promise<void> {
    const ata = this.ata(owner.publicKey);
    await this.transfer(owner, moveTo, await this.balance(ata));
    await this.send([createCloseAccountInstruction(ata, this.admin.publicKey, owner.publicKey)], owner);
  }

  setAtaOwner(owner: Keypair, ataOf: PublicKey, newOwner: PublicKey): Promise<void> {
    return this.send([createSetAuthorityInstruction(this.ata(ataOf), owner.publicKey, AuthorityType.AccountOwner, newOwner)], owner);
  }

  freeze(account: PublicKey): Promise<void> {
    return this.send([createFreezeAccountInstruction(account, this.mint, this.admin.publicKey)]);
  }

  thaw(account: PublicKey): Promise<void> {
    return this.send([createThawAccountInstruction(account, this.mint, this.admin.publicKey)]);
  }

  // Everything ever minted is in a known wallet or a vault, and the attacker never gained a cent.
  async check(): Promise<void> {
    let total = 0;
    for (const key of this.accounts) total += await this.balance(new PublicKey(key));
    expect(total, 'tokens in all wallets and vaults').to.equal(this.minted);
    expect(await this.balance(this.ata(this.attacker.publicKey)), 'attacker').to.be.at.most(START_BALANCE);
  }

  // ---------------------------------------------------------------- rides

  // `accepts` picks the ride by its address, which is part of what a panel is drawn from.
  rideRef(fare = FARE, accepts: (key: PublicKey) => boolean = () => true): RideRef {
    let id: Buffer;
    let key: PublicKey;
    do {
      id = this.nextBytes();
      const seeds = [Buffer.from('ride'), this.rider.publicKey.toBuffer(), id];
      [key] = PublicKey.findProgramAddressSync(seeds, this.rides.programId);
    } while (!accepts(key));
    const vault = this.ata(key);
    this.accounts.add(vault.toBase58());
    return { key, vault, id, termsHash: this.nextBytes(), fare };
  }

  bookIx(r: RideRef, over: { driver?: PublicKey; accounts?: Record<string, PublicKey> } = {}): Promise<TransactionInstruction> {
    return this.rides.methods
      .bookRide([...r.id], over.driver ?? this.driver.publicKey, new BN(r.fare), [...r.termsHash])
      .accountsPartial({
        payer: this.payer.publicKey,
        rider: this.rider.publicKey,
        usdcMint: this.mint,
        riderUsdc: this.ata(this.rider.publicKey),
        ...over.accounts,
      })
      .instruction();
  }

  async book(r: RideRef = this.rideRef()): Promise<RideRef> {
    await this.send([await this.bookIx(r)], this.payer, this.rider);
    return r;
  }

  // Any instruction whose accounts are just the signer and the ride.
  async act(name: string, signer: Keypair, r: RideRef, ...args: unknown[]): Promise<void> {
    const ix = await this.rides.methods[name](...args)
      .accountsPartial({ signer: signer.publicKey, ride: r.key })
      .instruction();
    await this.send([ix], signer);
  }

  accept(r: RideRef, signer = this.driver, fare = r.fare, terms = r.termsHash): Promise<void> {
    return this.act('acceptRide', signer, r, new BN(fare), [...terms]);
  }
  dispute(signer: Keypair, r: RideRef, asked = r.fare): Promise<void> {
    return this.act('openDispute', signer, r, new BN(asked));
  }
  offer(signer: Keypair, r: RideRef, refund: number): Promise<void> {
    return this.act('makeOffer', signer, r, new BN(refund));
  }
  acceptOffer(signer: Keypair, r: RideRef, refund: number): Promise<void> {
    return this.act('acceptOffer', signer, r, new BN(refund));
  }

  // By default a stranger pushes the money to the side's own ATA, which is allowed.
  async payOut(r: RideRef, to: Side, over: { signer?: Keypair; destination?: PublicKey; vault?: PublicKey } = {}): Promise<void> {
    const signer = over.signer ?? this.attacker;
    const ix = await this.rides.methods
      .payOut({ [to]: {} })
      .accountsPartial({
        signer: signer.publicKey,
        ride: r.key,
        vaultUsdc: over.vault ?? r.vault,
        destination: over.destination ?? this.ata(this[to].publicKey),
      })
      .instruction();
    await this.send([ix], signer);
  }

  async close(r: RideRef, over: Record<string, PublicKey> = {}): Promise<void> {
    const ix = await this.rides.methods
      .closeRide()
      .accountsPartial({
        signer: this.attacker.publicKey,
        ride: r.key,
        payer: this.payer.publicKey,
        vaultUsdc: r.vault,
        payerUsdc: null,
        ...over,
      })
      .instruction();
    await this.send([ix], this.attacker);
  }

  // Walks a fresh ride to `state` by the shortest honest path. The wait before each step is
  // different, so a step that writes the wrong time, or into the wrong field, is noticed.
  async rideIn(state: string, fare = FARE, ref = this.rideRef(fare)): Promise<RideRef> {
    const r = await this.book(ref);
    const steps: [string, string | null, number, () => Promise<void>][] = [
      ['onTheWay', 'acceptedAt', 11, () => this.accept(r)],
      ['arrived', 'arrivedAt', 23, () => this.act('markArrived', this.driver, r)],
      ['inTrip', 'startedAt', 47, () => this.act('startTrip', this.rider, r)],
      ['ended', 'endedAt', 95, () => this.act('endTrip', this.driver, r)],
      ['agreeing', 'disputedAt', 191, () => this.dispute(this.rider, r)],
      ['panel', null, 383, () => this.act('askPanel', this.rider, r)],
    ];
    const times: Record<string, number> = { bookedAt: await this.now(), acceptedAt: 0, arrivedAt: 0, startedAt: 0, endedAt: 0, disputedAt: 0, settledAt: 0 };
    const last = steps.findIndex(([name]) => name === state);
    for (const [, field, wait, step] of steps.slice(0, last + 1)) {
      await this.wait(wait);
      await step();
      if (field) times[field] = await this.now();
    }
    expect(await this.state(r)).to.equal(state);
    await this.hasTimes(r, times);
    return r;
  }

  async hasTimes(r: RideRef, expected: Record<string, number>): Promise<void> {
    const ride = await this.fetch(r);
    const stored = Object.fromEntries(Object.keys(expected).map((field) => [field, ride[field].toNumber()]));
    expect(stored).to.deep.equal(expected);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fetch(r: RideRef): Promise<any> {
    return this.rides.account.ride.fetch(r.key);
  }

  async state(r: RideRef): Promise<string> {
    return Object.keys((await this.fetch(r)).state)[0];
  }

  async exists(key: PublicKey): Promise<boolean> {
    return (await this.context.banksClient.getAccount(key)) !== null;
  }

  async lamports(key: PublicKey): Promise<number> {
    return Number(await this.context.banksClient.getBalance(key));
  }

  // The ride was settled just now and owes exactly this. Pays both sides, closes it and checks every balance.
  async settles(r: RideRef, rider: number, driver: number, state = 'settled'): Promise<void> {
    const ride = await this.fetch(r);
    expect(Object.keys(ride.state)[0]).to.equal(state);
    expect([ride.riderDue.toNumber(), ride.driverDue.toNumber()]).to.deep.equal([rider, driver]);
    expect(rider + driver).to.equal(r.fare);
    await this.hasTimes(r, { settledAt: await this.now() });
    for (const [side, due] of [['rider', rider], ['driver', driver]] as const) {
      const ata = this.ata(this[side].publicKey);
      const before = await this.balance(ata);
      if (due > 0) await this.payOut(r, side);
      else await this.refused(this.payOut(r, side), 'NothingDue');
      expect((await this.balance(ata)) - before, side).to.equal(due);
    }
    await this.close(r);
    expect(await this.exists(r.key)).to.equal(false);
    expect(await this.exists(r.vault)).to.equal(false);
  }
}
