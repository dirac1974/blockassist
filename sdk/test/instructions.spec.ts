import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BN } from '@coral-xyz/anchor';
import { Keypair, PublicKey, Transaction, type TransactionInstruction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';
import { compiledIdl, type ProgramName } from '../src/programs.js';

const ids = sdk.IDL_PROGRAM_IDS;
const k = () => Keypair.generate().publicKey;
const customer = k();
const assistant = k();
const mediator = k();
const cranker = k();
const admin = k();
const usdcMint = k();
const orderId = new Uint8Array(32).fill(7);
const listingId = new Uint8Array(32).fill(9);
const hash = new Uint8Array(32).fill(5);
const escrow = sdk.escrowPda(ids, orderId, customer);
const caseKey = sdk.casePda(ids, escrow);
const collateral = sdk.collateralPda(ids, assistant);
const listing = sdk.listingPda(ids, listingId, assistant);
// The customer rides, the assistant drives.
const ride = sdk.ridePda(ids, customer, orderId);
const reviewer = k();
// In the order the program wants them.
const listed = [1, 2, 3].map((n) => new PublicKey(new Uint8Array(32).fill(n)));
const disputedAt = 1_700_000_000n;
const panel = { ride, disputedAt, round: 0 };
const redraw = { ride, disputedAt, round: 1 };
const epoch = 3n;
const u64 = (n: bigint) => Buffer.from(new BigUint64Array([n]).buffer);
const signature = new Uint8Array(64).fill(6);
const disputedAtBytes = Buffer.alloc(8);
disputedAtBytes.writeBigInt64LE(disputedAt);

// On-chain field values the IDL's account-field seeds refer to (e.g. "escrow.orderId").
const fields: Record<string, Uint8Array> = {
  'escrow.orderId': orderId,
  'escrow.customer': customer.toBytes(),
  'escrow.assistant': assistant.toBytes(),
  'listing.listingId': listingId,
  'listing.lister': assistant.toBytes(),
  'case.escrow': escrow.toBytes(),
  'collateral.assistant': assistant.toBytes(),
  'escrow.usdcMint': usdcMint.toBytes(),
  'listing.usdcMint': usdcMint.toBytes(),
  'case.usdcMint': usdcMint.toBytes(),
  'collateral.usdcMint': usdcMint.toBytes(),
  'panel.ride': ride.toBytes(),
  'panel.disputedAt': disputedAtBytes,
  'panel.round': Uint8Array.of(0),
  'pool.epoch': u64(epoch),
  'config.poolsPosted': u64(epoch),
  'claims.reviewer': reviewer.toBytes(),
  'ride.disputedAt': disputedAtBytes,
  'ride.rider': customer.toBytes(),
  'ride.rideId': orderId,
  'ride.usdcMint': usdcMint.toBytes(),
};

interface Case {
  program: ProgramName;
  name: string;
  build: () => TransactionInstruction;
  args: Record<string, unknown>;
}

const cases: Case[] = [
  // escrow
  { program: 'escrow', name: 'initializeConfig', build: () => sdk.escrowInitializeConfigIx(ids, { authority: admin, usdcMint, admin }), args: { admin } },
  {
    program: 'escrow',
    name: 'initEscrow',
    build: () =>
      sdk.initEscrowIx(ids, { customer, usdcMint, orderId, listingId, orderHash: hash, termsHash: hash, amount: 25_000_000n, expectedAssistant: assistant }),
    args: { orderId, listingId, orderHash: hash, termsHash: hash, amount: 25_000_000n, expectedAssistant: assistant },
  },
  { program: 'escrow', name: 'fundEscrow', build: () => sdk.fundEscrowIx(ids, { customer, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'acceptListing', build: () => sdk.acceptListingIx(ids, { assistant, escrow, usdcMint, listingId }), args: {} },
  { program: 'escrow', name: 'markDelivered', build: () => sdk.markDeliveredIx(ids, { assistant, escrow, deliverableHash: hash }), args: { deliverableHash: hash } },
  { program: 'escrow', name: 'acceptDelivery', build: () => sdk.acceptDeliveryIx(ids, { customer, assistant, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'finalizeOptimistic', build: () => sdk.finalizeOptimisticIx(ids, { cranker, assistant, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'disputeDelivery', build: () => sdk.disputeDeliveryIx(ids, { disputer: customer, escrow }), args: {} },
  { program: 'escrow', name: 'cancelPreFund', build: () => sdk.cancelPreFundIx(ids, { customer, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'cancelPreProgress', build: () => sdk.cancelPreProgressIx(ids, { customer, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'reclaimExpired', build: () => sdk.reclaimExpiredIx(ids, { customer, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'expireDispute', build: () => sdk.expireDisputeIx(ids, { cranker, customer, escrow, usdcMint }), args: {} },
  { program: 'escrow', name: 'closeSettled', build: () => sdk.closeSettledIx(ids, { cranker, customer, recipient: assistant, escrow, usdcMint }), args: {} },
  // marketplace
  {
    program: 'marketplace',
    name: 'initializeConfig',
    build: () => sdk.marketplaceInitializeConfigIx(ids, { authority: admin, usdcMint, admin, feeTreasury: cranker }),
    args: { admin, feeTreasury: cranker },
  },
  { program: 'marketplace', name: 'setFeeTreasury', build: () => sdk.marketplaceSetFeeTreasuryIx(ids, { admin, feeTreasury: cranker }), args: { feeTreasury: cranker } },
  {
    program: 'marketplace',
    name: 'createListing',
    build: () =>
      sdk.createListingIx(ids, { lister: assistant, usdcMint, listingId, title: 'Ride', termsHash: hash, priceUsdcBase: 12n, durationSecs: 3600n }),
    args: { listingId, title: 'Ride', termsHash: hash, priceUsdcBase: 12n, durationSecs: 3600n },
  },
  { program: 'marketplace', name: 'cancelListing', build: () => sdk.cancelListingIx(ids, { lister: assistant, usdcMint, listingId }), args: {} },
  {
    program: 'marketplace',
    name: 'expireListing',
    build: () => sdk.expireListingIx(ids, { cranker, usdcMint, listingId, lister: assistant, feeTreasury: admin }),
    args: {},
  },
  // collateral
  { program: 'collateral', name: 'initializeConfig', build: () => sdk.collateralInitializeConfigIx(ids, { authority: admin, usdcMint, admin }), args: { admin } },
  { program: 'collateral', name: 'initCollateral', build: () => sdk.initCollateralIx(ids, { assistant, usdcMint }), args: {} },
  { program: 'collateral', name: 'deposit', build: () => sdk.depositCollateralIx(ids, { assistant, usdcMint, amount: 5n }), args: { amount: 5n } },
  { program: 'collateral', name: 'withdraw', build: () => sdk.withdrawCollateralIx(ids, { assistant, usdcMint, amount: 6n }), args: { amount: 6n } },
  // dispute
  {
    program: 'dispute',
    name: 'initializeConfig',
    build: () => sdk.disputeInitializeConfigIx(ids, { authority: admin, usdcMint, admin, mediator }),
    args: { admin, mediator },
  },
  { program: 'dispute', name: 'setMediator', build: () => sdk.setMediatorIx(ids, { admin, mediator }), args: { mediator } },
  {
    program: 'dispute',
    name: 'openCase',
    build: () => sdk.openCaseIx(ids, { opener: customer, escrow, usdcMint, assistant, bondAmount: 10_000_000n }),
    args: { bondAmount: 10_000_000n },
  },
  { program: 'dispute', name: 'submitEvidence', build: () => sdk.submitEvidenceIx(ids, { submitter: customer, escrow, evidenceHash: hash }), args: { evidenceHash: hash } },
  {
    program: 'dispute',
    name: 'rule',
    build: () => sdk.ruleIx(ids, { mediator, escrow, usdcMint, opener: customer, refundCustomer: true, winner: customer, collateral }),
    args: { refundCustomer: true },
  },
  {
    program: 'dispute',
    name: 'closeExpiredCase',
    build: () => sdk.closeExpiredCaseIx(ids, { cranker, escrow, usdcMint, opener: customer, collateral }),
    args: {},
  },
  // rides
  { program: 'rides', name: 'initializeConfig', build: () => sdk.ridesInitializeConfigIx(ids, { authority: admin, usdcMint, admin }), args: { admin } },
  {
    program: 'rides',
    name: 'bookRide',
    build: () =>
      sdk.bookRideIx(ids, { payer: cranker, rider: customer, driver: assistant, usdcMint, rideId: orderId, fare: 14_200_000n, termsHash: hash }),
    args: { rideId: orderId, driver: assistant, fare: 14_200_000n, termsHash: hash },
  },
  {
    program: 'rides',
    name: 'acceptRide',
    build: () => sdk.acceptRideIx(ids, { driver: assistant, ride, fare: 14_200_000n, termsHash: hash }),
    args: { fare: 14_200_000n, termsHash: hash },
  },
  { program: 'rides', name: 'cancelRide', build: () => sdk.cancelRideIx(ids, { signer: customer, ride }), args: {} },
  { program: 'rides', name: 'expireRide', build: () => sdk.expireRideIx(ids, { signer: cranker, ride }), args: {} },
  { program: 'rides', name: 'markArrived', build: () => sdk.markArrivedIx(ids, { signer: assistant, ride }), args: {} },
  { program: 'rides', name: 'startTrip', build: () => sdk.startTripIx(ids, { signer: customer, ride }), args: {} },
  { program: 'rides', name: 'endTrip', build: () => sdk.endTripIx(ids, { signer: assistant, ride }), args: {} },
  { program: 'rides', name: 'confirm', build: () => sdk.confirmRideIx(ids, { signer: customer, ride }), args: {} },
  { program: 'rides', name: 'finalize', build: () => sdk.finalizeRideIx(ids, { signer: cranker, ride }), args: {} },
  { program: 'rides', name: 'openDispute', build: () => sdk.openRideDisputeIx(ids, { signer: customer, ride, asked: 20_000n }), args: { asked: 20_000n } },
  { program: 'rides', name: 'makeOffer', build: () => sdk.makeOfferIx(ids, { signer: assistant, ride, refund: 10_000n }), args: { refund: 10_000n } },
  { program: 'rides', name: 'acceptOffer', build: () => sdk.acceptOfferIx(ids, { signer: customer, ride, refund: 10_000n }), args: { refund: 10_000n } },
  { program: 'rides', name: 'concede', build: () => sdk.concedeRideIx(ids, { signer: assistant, ride }), args: {} },
  { program: 'rides', name: 'askPanel', build: () => sdk.askPanelIx(ids, { signer: customer, ride }), args: {} },
  { program: 'rides', name: 'expireDispute', build: () => sdk.expireRideDisputeIx(ids, { signer: cranker, ride }), args: {} },
  {
    program: 'rides',
    name: 'payOut',
    build: () => sdk.payOutRideIx(ids, { signer: cranker, ride, usdcMint, to: sdk.RideParty.Driver, payee: assistant }),
    args: { to: { driver: {} } },
  },
  { program: 'rides', name: 'closeRide', build: () => sdk.closeRideIx(ids, { signer: cranker, ride, usdcMint, payer: admin }), args: {} },
  // jury
  { program: 'jury', name: 'initializeConfig', build: () => sdk.juryInitializeConfigIx(ids, { authority: admin, admin, operator: cranker, approver: mediator }), args: { admin, operator: cranker } },
  { program: 'jury', name: 'proposeOperator', build: () => sdk.proposeOperatorIx(ids, { admin, newOperator: cranker }), args: { newOperator: cranker } },
  { program: 'jury', name: 'acceptOperator', build: () => sdk.acceptOperatorIx(ids, { newOperator: cranker }), args: {} },
  { program: 'jury', name: 'proposeApprover', build: () => sdk.proposeApproverIx(ids, { approver: mediator, newApprover: cranker }), args: { newApprover: cranker } },
  { program: 'jury', name: 'acceptApprover', build: () => sdk.acceptApproverIx(ids, { newApprover: cranker }), args: {} },
  { program: 'jury', name: 'proposeAdmin', build: () => sdk.proposeAdminIx('jury', ids, { admin, newAdmin: cranker }), args: { newAdmin: cranker } },
  { program: 'jury', name: 'acceptAdmin', build: () => sdk.acceptAdminIx('jury', ids, { newAdmin: cranker }), args: {} },
  { program: 'jury', name: 'startPool', build: () => sdk.startPoolIx(ids, { payer: cranker, operator: mediator, epoch }), args: {} },
  {
    program: 'jury',
    name: 'addToPool',
    build: () => sdk.addToPoolIxs(ids, { payer: cranker, operator: mediator, epoch, riders: [listed[2], listed[0], listed[1]], drivers: [] })[0],
    args: { list: { riders: {} }, keys: listed },
  },
  { program: 'jury', name: 'submitPool', build: () => sdk.submitPoolIx(ids, { operator: mediator, epoch, eligibility: hash }), args: { eligibility: hash } },
  { program: 'jury', name: 'approvePool', build: () => sdk.approvePoolIx(ids, { approver: mediator, epoch, content: hash }), args: { content: hash } },
  { program: 'jury', name: 'closePool', build: () => sdk.closePoolIx(ids, { signer: cranker, epoch, payer: admin }), args: {} },
  { program: 'jury', name: 'closePool', build: () => sdk.closePoolIx(ids, { signer: mediator, epoch, payer: admin, draft: true }), args: {} },
  {
    program: 'jury',
    name: 'drawPanel',
    build: () => sdk.drawPanelIx(ids, { payer: cranker, ...panel, signature, pool: epoch, nextPool: null }),
    args: { round: 0, signature },
  },
  {
    program: 'jury',
    name: 'drawPanel',
    build: () => sdk.drawPanelIx(ids, { payer: cranker, ...redraw, signature, pool: epoch, nextPool: 4n }),
    args: { round: 1, signature },
  },
  { program: 'jury', name: 'claimSeat', build: () => sdk.claimSeatIx(ids, { payer: cranker, reviewer, ...panel }), args: {} },
  { program: 'jury', name: 'seatPanel', build: () => sdk.seatPanelIx(ids, { signer: cranker, ...panel }), args: {} },
  { program: 'jury', name: 'releaseClaim', build: () => sdk.releaseClaimIx(ids, { signer: cranker, reviewer, panel: sdk.panelPda(ids, panel), ride: panel.ride }), args: {} },
  { program: 'jury', name: 'closeClaims', build: () => sdk.closeClaimsIx(ids, { signer: cranker, reviewer, payer: admin }), args: {} },
  { program: 'jury', name: 'commitVote', build: () => sdk.commitVoteIx(ids, { reviewer, ...panel, commitment: hash }), args: { commitment: hash } },
  { program: 'jury', name: 'openVote', build: () => sdk.openVoteIx(ids, { signer: cranker, ...panel, seat: 2, vote: 4, salt: hash }), args: { seat: 2, vote: 4, salt: hash } },
  { program: 'jury', name: 'finalizePanel', build: () => sdk.finalizePanelIx(ids, { signer: cranker, ...panel }), args: {} },
  { program: 'jury', name: 'closePanel', build: () => sdk.closePanelIx(ids, { signer: cranker, ...panel, payer: admin }), args: {} },
  // admin
  ...(['escrow', 'marketplace', 'collateral', 'dispute', 'rides'] as const).flatMap((program): Case[] => [
    { program, name: 'proposeAdmin', build: () => sdk.proposeAdminIx(program, ids, { admin, newAdmin: cranker }), args: { newAdmin: cranker } },
    { program, name: 'acceptAdmin', build: () => sdk.acceptAdminIx(program, ids, { newAdmin: cranker }), args: {} },
    { program, name: 'setPaused', build: () => sdk.setPausedIx(program, ids, { admin, paused: true }), args: { paused: true } },
  ]),
  // registry
  { program: 'registry', name: 'registerAssistant', build: () => sdk.registerAssistantIx(ids, { assistant, metadataHash: hash }), args: { metadataHash: hash } },
  {
    program: 'registry',
    name: 'updateProfile',
    build: () => sdk.updateProfileIx(ids, { assistant, metadataHash: hash, active: false }),
    args: { metadataHash: hash, active: false },
  },
];

// Instructions only reachable through CPI or halted on-chain; deliberately without a builder.
const NO_BUILDER = new Set(['escrow.resolveDispute', 'marketplace.acceptListing', 'collateral.lockForDispute', 'collateral.unlockForDispute', 'collateral.slash', 'rides.resolveDispute']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type IdlAccount = { name: string; writable?: boolean; signer?: boolean; optional?: boolean; address?: string; pda?: any };

function seedBytes(seed: { kind: string; value?: number[]; path?: string }, args: Record<string, unknown>, keyOf: (n: string) => PublicKey): Uint8Array {
  if (seed.kind === 'const') return Uint8Array.from(seed.value!);
  if (seed.kind === 'arg') {
    const v = args[seed.path!];
    return v instanceof PublicKey ? v.toBytes() : (v as Uint8Array);
  }
  if (seed.path!.includes('.')) {
    const v = fields[seed.path!];
    if (!v) throw new Error(`no fixture for ${seed.path}`);
    return v;
  }
  return keyOf(seed.path!).toBytes();
}

function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(plain);
  if (v instanceof Uint8Array) return Array.from(v);
  if (typeof v === 'bigint' || BN.isBN(v)) return v.toString();
  return v instanceof PublicKey ? v.toBase58() : v;
}
const plainArgs = (a: object) => Object.fromEntries(Object.entries(a).map(([key, v]) => [key, plain(v)]));

describe('instruction builders', () => {
  it('cover every client-facing instruction in the IDLs', () => {
    const built = new Set(cases.map((c) => `${c.program}.${c.name}`));
    for (const program of ['escrow', 'marketplace', 'collateral', 'dispute', 'registry', 'rides', 'jury'] as ProgramName[]) {
      for (const ix of compiledIdl(program).idl.instructions) {
        const id = `${program}.${ix.name}`;
        expect(built.has(id) || NO_BUILDER.has(id), `${id} has no builder`).toBe(true);
      }
    }
  });

  it.each(cases.map((c) => [`${c.program}.${c.name}`, c] as const))('%s: data, account order, flags and PDAs follow the IDL', (_, c) => {
    const ix = c.build();
    const idlIx = compiledIdl(c.program).idl.instructions.find((i) => i.name === c.name)!;
    expect(ix.programId.equals(ids[c.program])).toBe(true);

    // data: discriminator + Borsh args
    expect(Array.from(ix.data.subarray(0, 8))).toEqual(idlIx.discriminator);
    const decoded = compiledIdl(c.program).coder.instruction.decode(ix.data);
    expect(decoded?.name).toBe(c.name);
    expect(plainArgs(decoded?.data ?? {})).toEqual(plainArgs(c.args));

    // account metas
    const accounts = idlIx.accounts as IdlAccount[];
    expect(ix.keys.length).toBe(accounts.length);
    const keyOf = (name: string) => ix.keys[accounts.findIndex((a) => a.name === name)].pubkey;
    accounts.forEach((acc, i) => {
      const meta = ix.keys[i];
      const omitted = acc.optional && meta.pubkey.equals(ix.programId);
      expect(meta.isSigner, `${acc.name} signer`).toBe(omitted ? false : !!acc.signer);
      expect(meta.isWritable, `${acc.name} writable`).toBe(omitted ? false : !!acc.writable);
      if (acc.address) expect(meta.pubkey.toBase58(), `${acc.name} address`).toBe(acc.address);
      if (acc.pda) {
        const seeds = acc.pda.seeds.map((s: { kind: string; value?: number[]; path?: string }) => seedBytes(s, c.args, keyOf));
        let programId = ids[c.program];
        if (acc.pda.program) {
          programId =
            acc.pda.program.kind === 'const' ? new PublicKey(Uint8Array.from(acc.pda.program.value)) : keyOf(acc.pda.program.path);
        }
        const [expected] = PublicKey.findProgramAddressSync(seeds, programId);
        expect(meta.pubkey.toBase58(), `${acc.name} PDA`).toBe(expected.toBase58());
      }
    });
  });

  it('rule without collateral passes the program ID for both optional accounts', () => {
    const ix = sdk.ruleIx(ids, { mediator, escrow, usdcMint, opener: customer, refundCustomer: false, winner: assistant, collateral: null });
    const names = (compiledIdl('dispute').idl.instructions.find((i) => i.name === 'rule')!.accounts as IdlAccount[]).map((a) => a.name);
    for (const n of ['assistantCollateral', 'collateralLock']) {
      const meta = ix.keys[names.indexOf(n)];
      expect(meta).toEqual({ pubkey: ids.dispute, isSigner: false, isWritable: false });
    }
  });

  it('emit_cpi! accounts: own event authority and program are filled in, CPI targets get theirs', () => {
    const names = (program: ProgramName, ixName: string) =>
      (compiledIdl(program).idl.instructions.find((i) => i.name === ixName)!.accounts as IdlAccount[]).map((a) => a.name);
    const at = (ix: TransactionInstruction, program: ProgramName, ixName: string, account: string) => {
      const i = names(program, ixName).indexOf(account);
      expect(i, `${program}.${ixName}.${account}`).toBeGreaterThanOrEqual(0);
      return ix.keys[i].pubkey.toBase58();
    };
    const fund = sdk.fundEscrowIx(ids, { customer, escrow, usdcMint });
    expect(at(fund, 'escrow', 'fundEscrow', 'eventAuthority')).toBe(sdk.eventAuthorityPda(ids.escrow).toBase58());
    expect(at(fund, 'escrow', 'fundEscrow', 'program')).toBe(ids.escrow.toBase58());
    expect(at(fund, 'escrow', 'fundEscrow', 'config')).toBe(sdk.escrowConfigPda(ids).toBase58());
    const accept = sdk.acceptListingIx(ids, { assistant, escrow, usdcMint, listingId });
    expect(at(accept, 'escrow', 'acceptListing', 'marketplaceEventAuthority')).toBe(sdk.eventAuthorityPda(ids.marketplace).toBase58());
    expect(at(accept, 'escrow', 'acceptListing', 'marketplaceConfig')).toBe(sdk.marketplaceConfigPda(ids).toBase58());
    const rule = sdk.ruleIx(ids, { mediator, escrow, usdcMint, opener: customer, refundCustomer: true, winner: customer, collateral });
    expect(at(rule, 'dispute', 'rule', 'escrowEventAuthority')).toBe(sdk.eventAuthorityPda(ids.escrow).toBase58());
    expect(at(rule, 'dispute', 'rule', 'collateralEventAuthority')).toBe(sdk.eventAuthorityPda(ids.collateral).toBase58());
    expect(at(rule, 'dispute', 'rule', 'eventAuthority')).toBe(sdk.eventAuthorityPda(ids.dispute).toBase58());
    const open = sdk.openCaseIx(ids, { opener: customer, escrow, usdcMint, assistant, bondAmount: 10_000_000n });
    expect(at(open, 'dispute', 'openCase', 'collateralVault')).toBe(sdk.collateralVault(usdcMint, collateral).toBase58());
  });

  it('openCase derives the case, bond vault, collateral and lock accounts', () => {
    const ix = sdk.openCaseIx(ids, { opener: customer, escrow, usdcMint, assistant, bondAmount: 10_000_000n });
    const keys = ix.keys.map((m) => m.pubkey.toBase58());
    expect(keys).toContain(caseKey.toBase58());
    expect(keys).toContain(sdk.bondVault(usdcMint, caseKey).toBase58());
    expect(keys).toContain(sdk.collateralLockPda(ids, collateral, caseKey).toBase58());
    expect(keys).toContain(sdk.resolverPda(ids).toBase58());
    expect(keys).not.toContain(listing.toBase58());
  });

  // The program's unit test reads the same file, so this compares the helper with the program.
  it('a sealed vote hashes to what the program expects', () => {
    const file = join(__dirname, '..', '..', 'contracts', 'programs', 'jury', 'src', 'vote-vectors.json');
    const vectors = JSON.parse(readFileSync(file, 'utf8'));
    const example = { ...ids, jury: new PublicKey(vectors.juryProgram) };
    expect(vectors.cases).toHaveLength(3);
    for (const c of vectors.cases) {
      const panel = { ride: new PublicKey(c.ride), disputedAt: BigInt(c.disputedAt), round: c.round };
      expect(sdk.panelPda(example, panel).toBase58()).toBe(c.panel);
      const salt = Buffer.from(c.salt, 'hex');
      const bytes = sdk.voteCommitmentBytes(example, { ...panel, reviewer: new PublicKey(c.reviewer), vote: c.vote, salt });
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(c.commitment);
    }
  });

  it('new lists are compared with the ones posted right before; only the first have none', () => {
    const add = (at: bigint) => sdk.addToPoolIxs(ids, { payer: cranker, operator: mediator, epoch: at, riders: listed, drivers: [] })[0];
    const submit = (at: bigint) => sdk.submitPoolIx(ids, { operator: mediator, epoch: at, eligibility: hash });
    const approve = (at: bigint) => sdk.approvePoolIx(ids, { approver: mediator, epoch: at, content: hash });
    for (const [name, build] of Object.entries({ addToPool: add, submitPool: submit, approvePool: approve })) {
      const accounts = (compiledIdl('jury').idl.instructions.find((i) => i.name === name)!.accounts as IdlAccount[]).map((a) => a.name);
      const previous = (at: bigint) => build(at).keys[accounts.indexOf('previous')].pubkey.toBase58();
      expect(previous(3n), name).toBe(sdk.poolPda(ids, 2n).toBase58());
      expect(previous(0n), name).toBe(ids.jury.toBase58());
    }
  });

  it('a draw names the panel of the round before and the lists that came later', () => {
    const accounts = (compiledIdl('jury').idl.instructions.find((i) => i.name === 'drawPanel')!.accounts as IdlAccount[]).map((a) => a.name);
    const at = (ix: TransactionInstruction, name: string) => ix.keys[accounts.indexOf(name)].pubkey.toBase58();
    const input = { payer: cranker, signature, pool: epoch };
    const first = sdk.drawPanelIx(ids, { ...input, ...panel, nextPool: null });
    // An account that is left out is passed as the program's own address.
    for (const name of ['nextPool', 'previous']) expect(at(first, name)).toBe(ids.jury.toBase58());
    const second = sdk.drawPanelIx(ids, { ...input, ...redraw, nextPool: 4n });
    expect(at(second, 'previous')).toBe(sdk.panelPda(ids, panel).toBase58());
    expect(at(second, 'pool')).toBe(sdk.poolPda(ids, 3n).toBase58());
    expect(at(second, 'nextPool')).toBe(sdk.poolPda(ids, 4n).toBase58());
    expect(() => sdk.drawPanelIx(ids, { ...input, ...panel, nextPool: null, signature: hash })).toThrow(/64 bytes/);
  });

  it('lists are split into transactions that fit, riders first, and refuse repeats', () => {
    const people = Array.from({ length: sdk.POOL_KEYS_PER_IX + 1 }, k);
    const input = { payer: cranker, operator: mediator, epoch, riders: people, drivers: people };
    const ixs = sdk.addToPoolIxs(ids, input);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const calls = ixs.map((ix) => compiledIdl('jury').coder.instruction.decode(ix.data)!.data as any);
    expect(calls.map((c) => [Object.keys(c.list)[0], c.keys.length])).toEqual([['riders', 20], ['riders', 1], ['drivers', 20], ['drivers', 1]]);
    const sorted = people.map((key) => Buffer.from(key.toBytes()).toString('hex')).sort();
    expect([...calls[0].keys, ...calls[1].keys].map((key: PublicKey) => Buffer.from(key.toBytes()).toString('hex'))).toEqual(sorted);
    const tx = new Transaction({ feePayer: cranker, blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 0 }).add(ixs[0]);
    // 1,232 bytes at most, two signatures included.
    expect(tx.serializeMessage().length + 1 + 2 * 64).toBeLessThanOrEqual(1_232);
    expect(() => sdk.addToPoolIxs(ids, { ...input, drivers: [people[0], people[0]] })).toThrow(/listed twice/);
  });

  it('payOut pays the ATA of the named side, or another account it names', () => {
    const base = { signer: customer, ride, usdcMint, to: sdk.RideParty.Rider, payee: customer };
    const at = (ix: TransactionInstruction) => ix.keys[3].pubkey.toBase58();
    expect(at(sdk.payOutRideIx(ids, base))).toBe(sdk.usdcAta(usdcMint, customer).toBase58());
    expect(at(sdk.payOutRideIx(ids, { ...base, destination: cranker }))).toBe(cranker.toBase58());
  });

  it('rejects malformed input before encoding', () => {
    expect(() => sdk.markDeliveredIx(ids, { assistant, escrow, deliverableHash: new Uint8Array(31) })).toThrow(/32 bytes/);
    expect(() =>
      sdk.initEscrowIx(ids, { customer, usdcMint, orderId, listingId, orderHash: hash, termsHash: hash, amount: -1n, expectedAssistant: assistant }),
    ).toThrow(/u64/);
  });

  it('account names are type-checked against the IDL', () => {
    // @ts-expect-error -- `vault` is not an account of escrow.fundEscrow (it is `vaultUsdc`)
    expect(() => sdk.buildInstruction('escrow', ids, 'fundEscrow', {}, { customer, config: customer, escrow, customerUsdc: customer, vault: customer })).toThrow(
      /missing account vaultUsdc/,
    );
  });
});
