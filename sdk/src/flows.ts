import { createAssociatedTokenAccountIdempotentInstruction } from '@solana/spl-token';
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
  type Commitment,
  type Signer,
  type TransactionInstruction,
} from '@solana/web3.js';
import {
  EscrowStatus,
  RideParty,
  RideStatus,
  fetchCase,
  fetchClaims,
  fetchCollateral,
  fetchCollateralConfig,
  fetchDisputeConfig,
  fetchEscrow,
  fetchEscrowConfig,
  fetchJuryConfig,
  fetchListing,
  fetchMarketplaceConfig,
  fetchPanel,
  fetchPool,
  fetchRide,
  fetchRidesConfig,
  type CaseAccount,
  type EscrowAccount,
  type PanelAccount,
  type PoolAccount,
  type RideAccount,
} from './accounts.js';
import { clusterConfig, type Cluster, type ClusterConfig, type ProgramIds } from './config.js';
import { DEFAULT_LISTING_DURATION_SECS, DRAW_COMPUTE_UNITS, MIN_BOND_USDC_BASE, QUORUM } from './constants.js';
import { firstDrawBeacon, wasPublicBeforeBooking, type Sha256 } from './draw.js';
import { parseTransactionEvents, type BlockAssistEvent } from './events.js';
import * as ix from './instructions.js';
import { reviewPool, type PoolReview } from './lists.js';
import { casePda, collateralPda, escrowPda, escrowVault, listingPda, panelPda, ridePda, rideVault, usdcAta, type Bytes32 } from './pda.js';

// Claimed a seat and did not get one: known once the panel is seated, or never can be.
function passedOver(panel: PanelAccount, reviewer: PublicKey, now: bigint): boolean {
  const seated = panel.reviewers.some((key) => key !== null);
  if (seated) return !panel.reviewers.some((key) => key?.equals(reviewer));
  return now >= panel.claimDeadline && panel.claimed.filter(Boolean).length < QUORUM;
}

export type FlowResult<T = object> = T & { instructions: TransactionInstruction[] };

// So many fit one transaction with room for a claimSeatIx and a fee payer of its own.
const RELEASES_PER_TRANSACTION = 6;

export function randomBytes32(): Uint8Array {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return b;
}

// Idempotent ATA creation for owner's USDC account, paid by payer.
export function createUsdcAtaIx(payer: PublicKey, owner: PublicKey, usdcMint: PublicKey): TransactionInstruction {
  return createAssociatedTokenAccountIdempotentInstruction(payer, usdcAta(usdcMint, owner), owner, usdcMint);
}

// High-level flows: each returns the instructions for one transaction (nothing is sent) plus the
// addresses involved. Reads on-chain state where the accounts depend on it.
export class BlockAssistClient {
  readonly config: ClusterConfig;
  readonly connection: Connection;
  readonly ids: ProgramIds;
  readonly commitment: Commitment;
  private usdcMint: PublicKey | null;

  constructor(config: ClusterConfig | Cluster, connection?: Connection, commitment: Commitment = 'confirmed') {
    this.config = typeof config === 'string' ? clusterConfig(config) : config;
    this.commitment = commitment;
    this.connection = connection ?? new Connection(this.config.rpcUrl, commitment);
    this.ids = this.config.programIds;
    this.usdcMint = this.config.usdcMint;
  }

  // The configured mint, or the one pinned in EscrowConfig (localnet).
  async getUsdcMint(): Promise<PublicKey> {
    if (!this.usdcMint) {
      const cfg = await fetchEscrowConfig(this.connection, this.ids, this.commitment);
      if (!cfg) throw new Error('EscrowConfig not initialised and no usdcMint configured');
      this.usdcMint = cfg.usdcMint;
    }
    return this.usdcMint;
  }

  async getEscrow(escrow: PublicKey): Promise<EscrowAccount> {
    const e = await fetchEscrow(this.connection, this.ids, escrow, this.commitment);
    if (!e) throw new Error(`escrow ${escrow.toBase58()} not found`);
    return e;
  }

  async getCase(escrow: PublicKey): Promise<CaseAccount> {
    const key = casePda(this.ids, escrow);
    const c = await fetchCase(this.connection, this.ids, key, this.commitment);
    if (!c) throw new Error(`dispute case ${key.toBase58()} not found`);
    return c;
  }

  // ------------------------------------------------------------ marketplace (assistant)

  async createListing(p: {
    lister: PublicKey;
    title: string;
    termsHash: Bytes32;
    priceUsdcBase: bigint;
    durationSecs?: bigint;
    listingId?: Bytes32;
  }): Promise<FlowResult<{ listingId: Uint8Array; listing: PublicKey }>> {
    const usdcMint = await this.getUsdcMint();
    const listingId = p.listingId ?? randomBytes32();
    return {
      listingId,
      listing: listingPda(this.ids, listingId, p.lister),
      instructions: [
        ix.createListingIx(this.ids, {
          lister: p.lister,
          usdcMint,
          listingId,
          title: p.title,
          termsHash: p.termsHash,
          priceUsdcBase: p.priceUsdcBase,
          durationSecs: p.durationSecs ?? BigInt(DEFAULT_LISTING_DURATION_SECS),
        }),
      ],
    };
  }

  async cancelListing(p: { lister: PublicKey; listingId: Bytes32 }): Promise<FlowResult> {
    const usdcMint = await this.getUsdcMint();
    return {
      instructions: [
        createUsdcAtaIx(p.lister, p.lister, usdcMint),
        ix.cancelListingIx(this.ids, { lister: p.lister, usdcMint, listingId: p.listingId }),
      ],
    };
  }

  // ------------------------------------------------------------ escrow (customer)

  // init_escrow + fund_escrow in one transaction. amount defaults to the listing's price.
  async createAndFundEscrow(p: {
    customer: PublicKey;
    lister: PublicKey;
    listingId: Bytes32;
    orderHash: Bytes32;
    termsHash: Bytes32;
    amount?: bigint;
    orderId?: Bytes32;
  }): Promise<FlowResult<{ orderId: Uint8Array; escrow: PublicKey; vault: PublicKey; amount: bigint }>> {
    const usdcMint = await this.getUsdcMint();
    let amount = p.amount;
    if (amount === undefined) {
      const listing = await fetchListing(this.connection, this.ids, listingPda(this.ids, p.listingId, p.lister), this.commitment);
      if (!listing) throw new Error('listing not found; pass amount explicitly');
      amount = listing.priceUsdcBase;
    }
    const orderId = p.orderId ?? randomBytes32();
    const escrow = escrowPda(this.ids, orderId, p.customer);
    return {
      orderId,
      escrow,
      vault: escrowVault(usdcMint, escrow),
      amount,
      instructions: [
        ix.initEscrowIx(this.ids, {
          customer: p.customer,
          usdcMint,
          orderId,
          listingId: p.listingId,
          orderHash: p.orderHash,
          termsHash: p.termsHash,
          amount,
          expectedAssistant: p.lister,
        }),
        ix.fundEscrowIx(this.ids, { customer: p.customer, escrow, usdcMint }),
      ],
    };
  }

  async acceptDelivery(p: { customer: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.customer, e.assistant, e.usdcMint),
        ix.acceptDeliveryIx(this.ids, { customer: p.customer, escrow: p.escrow, usdcMint: e.usdcMint, assistant: e.assistant }),
      ],
    };
  }

  // Initialized -> cancel_pre_fund; Funded -> cancel_pre_progress.
  async cancelPreProgress(p: { customer: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    const args = { customer: p.customer, escrow: p.escrow, usdcMint: e.usdcMint };
    const cancel = e.status === EscrowStatus.Initialized ? ix.cancelPreFundIx(this.ids, args) : ix.cancelPreProgressIx(this.ids, args);
    return { instructions: [createUsdcAtaIx(p.customer, p.customer, e.usdcMint), cancel] };
  }

  async reclaimExpired(p: { customer: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.customer, p.customer, e.usdcMint),
        ix.reclaimExpiredIx(this.ids, { customer: p.customer, escrow: p.escrow, usdcMint: e.usdcMint }),
      ],
    };
  }

  // ------------------------------------------------------------ escrow (assistant)

  async acceptListing(p: { assistant: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.assistant, p.assistant, e.usdcMint),
        ix.acceptListingIx(this.ids, { assistant: p.assistant, escrow: p.escrow, usdcMint: e.usdcMint, listingId: e.listingId }),
      ],
    };
  }

  async markDelivered(p: { assistant: PublicKey; escrow: PublicKey; deliverableHash: Bytes32 }): Promise<FlowResult> {
    return { instructions: [ix.markDeliveredIx(this.ids, p)] };
  }

  // ------------------------------------------------------------ disputes (parties, mediator)

  async disputeDelivery(p: { disputer: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    return { instructions: [ix.disputeDeliveryIx(this.ids, p)] };
  }

  async openCase(p: { opener: PublicKey; escrow: PublicKey; bondAmount?: bigint }): Promise<FlowResult<{ case: PublicKey }>> {
    const e = await this.getEscrow(p.escrow);
    return {
      case: casePda(this.ids, p.escrow),
      instructions: [
        ix.openCaseIx(this.ids, {
          opener: p.opener,
          escrow: p.escrow,
          usdcMint: e.usdcMint,
          assistant: e.assistant,
          bondAmount: p.bondAmount ?? MIN_BOND_USDC_BASE,
        }),
      ],
    };
  }

  async submitEvidence(p: { submitter: PublicKey; escrow: PublicKey; evidenceHash: Bytes32 }): Promise<FlowResult> {
    return { instructions: [ix.submitEvidenceIx(this.ids, p)] };
  }

  // Mediator ruling: settles the escrow and the bond to the winner, unlocks collateral, closes the case.
  async rule(p: { mediator: PublicKey; escrow: PublicKey; refundCustomer: boolean }): Promise<FlowResult<{ winner: PublicKey }>> {
    const c = await this.getCase(p.escrow);
    const winner = p.refundCustomer ? c.customer : c.assistant;
    return {
      winner,
      instructions: [
        createUsdcAtaIx(p.mediator, winner, c.usdcMint),
        ix.ruleIx(this.ids, {
          mediator: p.mediator,
          escrow: p.escrow,
          usdcMint: c.usdcMint,
          opener: c.opener,
          refundCustomer: p.refundCustomer,
          winner,
          collateral: c.collateral,
        }),
      ],
    };
  }

  // ------------------------------------------------------------ cranks (anyone)

  async finalizeOptimistic(p: { cranker: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.cranker, e.assistant, e.usdcMint),
        ix.finalizeOptimisticIx(this.ids, { cranker: p.cranker, escrow: p.escrow, usdcMint: e.usdcMint, assistant: e.assistant }),
      ],
    };
  }

  async expireDispute(p: { cranker: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.cranker, e.customer, e.usdcMint),
        ix.expireDisputeIx(this.ids, { cranker: p.cranker, escrow: p.escrow, usdcMint: e.usdcMint, customer: e.customer }),
      ],
    };
  }

  // Returns the bond to the opener and unlocks collateral once the response window has passed.
  async closeExpiredCase(p: { cranker: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const c = await this.getCase(p.escrow);
    return {
      instructions: [
        createUsdcAtaIx(p.cranker, c.opener, c.usdcMint),
        ix.closeExpiredCaseIx(this.ids, {
          cranker: p.cranker,
          escrow: p.escrow,
          usdcMint: c.usdcMint,
          opener: c.opener,
          collateral: c.collateral,
        }),
      ],
    };
  }

  // Completed / Refunded: sweeps the vault to the paid party and closes the escrow (rent -> customer).
  async closeSettled(p: { cranker: PublicKey; escrow: PublicKey }): Promise<FlowResult> {
    const e = await this.getEscrow(p.escrow);
    if (e.status !== EscrowStatus.Completed && e.status !== EscrowStatus.Refunded) {
      throw new Error(`closeSettled: escrow is ${e.status}, expected Completed or Refunded`);
    }
    const recipient = e.status === EscrowStatus.Completed ? e.assistant : e.customer;
    return {
      instructions: [
        createUsdcAtaIx(p.cranker, recipient, e.usdcMint),
        ix.closeSettledIx(this.ids, { cranker: p.cranker, escrow: p.escrow, usdcMint: e.usdcMint, customer: e.customer, recipient }),
      ],
    };
  }

  // ------------------------------------------------------------ collateral (assistant)

  // Creates the collateral account first if it does not exist.
  async depositCollateral(p: { assistant: PublicKey; amount: bigint }): Promise<FlowResult<{ collateral: PublicKey }>> {
    const usdcMint = await this.getUsdcMint();
    const collateral = collateralPda(this.ids, p.assistant);
    const existing = await fetchCollateral(this.connection, this.ids, collateral, this.commitment);
    const instructions = existing ? [] : [ix.initCollateralIx(this.ids, { assistant: p.assistant, usdcMint })];
    instructions.push(ix.depositCollateralIx(this.ids, { assistant: p.assistant, usdcMint, amount: p.amount }));
    return { collateral, instructions };
  }

  async withdrawCollateral(p: { assistant: PublicKey; amount: bigint }): Promise<FlowResult> {
    const usdcMint = await this.getUsdcMint();
    return {
      instructions: [
        createUsdcAtaIx(p.assistant, p.assistant, usdcMint),
        ix.withdrawCollateralIx(this.ids, { assistant: p.assistant, usdcMint, amount: p.amount }),
      ],
    };
  }

  // ------------------------------------------------------------ rides
  // The other steps need nothing from the chain; use their instruction builders directly.

  async getRide(ride: PublicKey): Promise<RideAccount> {
    const r = await fetchRide(this.connection, this.ids, ride, this.commitment);
    if (!r) throw new Error(`ride ${ride.toBase58()} not found`);
    return r;
  }

  // The latest panel of the ride's current or last dispute; null if none was drawn or its rent was
  // returned.
  async getPanel(ride: PublicKey): Promise<PanelAccount | null> {
    const { disputedAt } = await this.getRide(ride);
    const at = (round: number) => fetchPanel(this.connection, this.ids, panelPda(this.ids, { ride, disputedAt, round }), this.commitment);
    return (await at(1)) ?? (await at(0));
  }

  // The lists a ride booked at bookedAt uses: the newest ones that were public 72 hours before. null
  // means that no panel is possible, and that the 7-day fallback would decide a dispute.
  async getPoolFor(bookedAt: bigint): Promise<PoolAccount | null> {
    const config = await fetchJuryConfig(this.connection, this.ids, this.commitment);
    if (!config) return null;
    for (let epoch = config.poolsPosted - 1n; epoch >= config.oldestPool; epoch--) {
      const pool = await fetchPool(this.connection, this.ids, epoch, this.commitment);
      if (pool?.postedAt && wasPublicBeforeBooking(pool.postedAt, bookedAt)) return pool;
    }
    return null;
  }

  // For the approver: the lists the operator has submitted, who joined and who left. null if none wait.
  async reviewSubmittedPool(sha256: Sha256): Promise<PoolReview | null> {
    const config = await fetchJuryConfig(this.connection, this.ids, this.commitment);
    if (!config) return null;
    const { poolsPosted } = config;
    const draft = await fetchPool(this.connection, this.ids, poolsPosted, this.commitment);
    if (!draft?.content) return null;
    const previous = poolsPosted === 0n ? null : await fetchPool(this.connection, this.ids, poolsPosted - 1n, this.commitment);
    return reviewPool(sha256, draft, previous);
  }

  // Number of the drand beacon that decides the next draw for this ride. Fetch its signature from any
  // evmnet relay once it is out; the program checks it, so the relay need not be trusted.
  async getDrawBeacon(ride: PublicKey): Promise<{ round: number; beacon: bigint }> {
    const { disputedAt } = await this.getRide(ride);
    const panel = await this.getPanel(ride);
    if (!panel) return { round: 0, beacon: firstDrawBeacon(disputedAt) };
    if (panel.redrawBeacon === null) throw new Error('the panel was already drawn again once');
    return { round: 1, beacon: panel.redrawBeacon };
  }

  // Anyone can send this; the caller has no say in who is drawn.
  async drawPanel(p: { payer: PublicKey; ride: PublicKey; round: number; signature: Uint8Array }): Promise<FlowResult<{ panel: PublicKey }>> {
    const { bookedAt, disputedAt } = await this.getRide(p.ride);
    const [pool, config] = [await this.getPoolFor(bookedAt), await fetchJuryConfig(this.connection, this.ids, this.commitment)];
    if (!pool || !config) throw new Error('no lists were public 72 hours before this ride was booked');
    const next = pool.epoch + 1n;
    const ref = { ride: p.ride, disputedAt, round: p.round };
    return {
      panel: panelPda(this.ids, ref),
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: DRAW_COMPUTE_UNITS }),
        ix.drawPanelIx(this.ids, {
          ...ref,
          payer: p.payer,
          signature: p.signature,
          pool: pool.epoch,
          nextPool: next < config.poolsPosted ? next : null,
        }),
      ],
    };
  }

  // Whatever still counts towards a reviewer's limits without need. A full record takes two transactions.
  // Send them first and claimSeatIx separately after them. Anyone may release a claim, and one that is
  // gone already fails its whole transaction: after a failure, call this again and send what it says then.
  // now: the chain's time, if it differs from this device's.
  async releaseClaims(p: { signer: PublicKey; reviewer: PublicKey; now?: bigint }): Promise<FlowResult[]> {
    const { now = BigInt(Math.floor(Date.now() / 1_000)) } = p;
    const record = await fetchClaims(this.connection, this.ids, p.reviewer, this.commitment);
    const instructions: TransactionInstruction[] = [];
    for (const { panel: address } of record?.latest ?? []) {
      const panel = await fetchPanel(this.connection, this.ids, address, this.commitment);
      const ride = panel && (await fetchRide(this.connection, this.ids, panel.ride, this.commitment));
      const awaited = !!panel && ride?.status === RideStatus.Panel && ride.disputedAt === panel.disputedAt;
      if (awaited && !passedOver(panel, p.reviewer, now)) continue;
      instructions.push(ix.releaseClaimIx(this.ids, { ...p, panel: address, ride: panel?.ride ?? null }));
    }
    const transactions = Array.from({ length: Math.ceil(instructions.length / RELEASES_PER_TRANSACTION) }, (_, i) => i * RELEASES_PER_TRANSACTION);
    return transactions.map((from) => ({ instructions: instructions.slice(from, from + RELEASES_PER_TRANSACTION) }));
  }

  // payer (rent only) and rider (fare) both sign; they may be the same key.
  async bookRide(p: {
    payer: PublicKey;
    rider: PublicKey;
    driver: PublicKey;
    fare: bigint;
    termsHash: Bytes32;
    rideId?: Bytes32;
  }): Promise<FlowResult<{ rideId: Uint8Array; ride: PublicKey; vault: PublicKey }>> {
    const usdcMint = await this.getUsdcMint();
    const rideId = p.rideId ?? randomBytes32();
    const ride = ridePda(this.ids, p.rider, rideId);
    return {
      rideId,
      ride,
      vault: rideVault(usdcMint, ride),
      instructions: [ix.bookRideIx(this.ids, { ...p, usdcMint, rideId })],
    };
  }

  // The rider confirms and the driver is paid in the same transaction. feePayer pays for the
  // driver's token account if there is none. If the driver's account is frozen this fails as a
  // whole; send confirmRideIx alone then, and the payout waits.
  async confirmAndPay(p: { rider: PublicKey; ride: PublicKey; feePayer: PublicKey }): Promise<FlowResult> {
    const r = await this.getRide(p.ride);
    return {
      instructions: [ix.confirmRideIx(this.ids, { signer: p.rider, ride: p.ride }), ...this.payRide(r, p.ride, RideParty.Driver, p.feePayer)],
    };
  }

  // Sends a settled ride's money to the token accounts of whoever is still owed, one transaction
  // per side so that one side's frozen account cannot hold up the other's.
  async payOutRide(p: { signer: PublicKey; ride: PublicKey }): Promise<{ to: RideParty; instructions: TransactionInstruction[] }[]> {
    const r = await this.getRide(p.ride);
    const owed = [
      { to: RideParty.Rider, due: r.riderDue },
      { to: RideParty.Driver, due: r.driverDue },
    ];
    return owed.filter((o) => o.due > 0n).map(({ to }) => ({ to, instructions: this.payRide(r, p.ride, to, p.signer) }));
  }

  private payRide(r: RideAccount, ride: PublicKey, to: RideParty, signer: PublicKey): TransactionInstruction[] {
    const payee = to === RideParty.Rider ? r.rider : r.driver;
    return [
      createUsdcAtaIx(signer, payee, r.usdcMint),
      ix.payOutRideIx(this.ids, { signer, ride, usdcMint: r.usdcMint, to, payee }),
    ];
  }

  // Rent, and any tokens somebody sent to the vault by hand, go to whoever paid for the booking.
  async closeRide(p: { signer: PublicKey; ride: PublicKey }): Promise<FlowResult> {
    const r = await this.getRide(p.ride);
    const extra = await this.connection.getTokenAccountBalance(rideVault(r.usdcMint, p.ride), this.commitment);
    const base = { ...p, usdcMint: r.usdcMint, payer: r.payer };
    if (extra.value.amount === '0') return { instructions: [ix.closeRideIx(this.ids, base)] };
    return {
      instructions: [
        createUsdcAtaIx(p.signer, r.payer, r.usdcMint),
        ix.closeRideIx(this.ids, { ...base, payerUsdc: usdcAta(r.usdcMint, r.payer) }),
      ],
    };
  }

  // ------------------------------------------------------------ admin (every program but registry)

  // Paused flag per program (null when that config is not initialised). A paused program refuses
  // only entry actions; every exit, refund and settlement keeps working.
  async pauseStatus(): Promise<Record<ix.PausableProgram, boolean | null>> {
    const [escrow, marketplace, collateral, dispute, rides] = await Promise.all([
      fetchEscrowConfig(this.connection, this.ids, this.commitment),
      fetchMarketplaceConfig(this.connection, this.ids, this.commitment),
      fetchCollateralConfig(this.connection, this.ids, this.commitment),
      fetchDisputeConfig(this.connection, this.ids, this.commitment),
      fetchRidesConfig(this.connection, this.ids, this.commitment),
    ]);
    return {
      escrow: escrow?.paused ?? null,
      marketplace: marketplace?.paused ?? null,
      collateral: collateral?.paused ?? null,
      dispute: dispute?.paused ?? null,
      rides: rides?.paused ?? null,
    };
  }

  async setPaused(p: { program: ix.PausableProgram; admin: PublicKey; paused: boolean }): Promise<FlowResult> {
    return { instructions: [ix.setPausedIx(p.program, this.ids, { admin: p.admin, paused: p.paused })] };
  }

  // Two-step transfer: the admin proposes, the proposed key accepts (PublicKey.default cancels).
  async proposeAdmin(p: { program: ix.AdminProgram; admin: PublicKey; newAdmin: PublicKey }): Promise<FlowResult> {
    return { instructions: [ix.proposeAdminIx(p.program, this.ids, { admin: p.admin, newAdmin: p.newAdmin })] };
  }

  async acceptAdmin(p: { program: ix.AdminProgram; newAdmin: PublicKey }): Promise<FlowResult> {
    return { instructions: [ix.acceptAdminIx(p.program, this.ids, { newAdmin: p.newAdmin })] };
  }

  // ------------------------------------------------------------ events

  // BlockAssist events of a confirmed transaction (emit_cpi! inner instructions, log fallback for
  // older deployments); empty for a failed transaction. Throws if the transaction is not found.
  async getEvents(signature: string): Promise<BlockAssistEvent[]> {
    const tx = await this.connection.getTransaction(signature, {
      commitment: this.commitment === 'processed' ? 'confirmed' : (this.commitment as 'confirmed' | 'finalized'),
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) throw new Error(`transaction ${signature} not found`);
    return parseTransactionEvents(this.ids, tx);
  }

  // ------------------------------------------------------------ sending (servers, scripts, tests)

  // Signs with `signers` (the first is the fee payer) and confirms. Wallet apps sign the
  // instructions themselves instead.
  async send(instructions: TransactionInstruction[], signers: Signer[]): Promise<string> {
    const tx = new Transaction().add(...instructions);
    tx.feePayer = signers[0].publicKey;
    return sendAndConfirmTransaction(this.connection, tx, signers, { commitment: this.commitment });
  }
}
