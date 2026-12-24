// Instruction builders: each returns one TransactionInstruction (nothing is sent). Accounts are
// derived from the seeds in the Rust programs; token accounts default to the owner's USDC ATA.
//
// The emit_cpi! accounts (`eventAuthority`, `program`) of the called program are filled in by
// buildInstruction; event authorities of CPI'd programs are passed here explicitly.
//
// Not exposed (no client calls them directly): escrow resolve_dispute (resolver PDA, via dispute
// rule), marketplace accept_listing (escrow PDA, via escrow accept_listing), collateral
// lock_for_dispute / unlock_for_dispute (resolver PDA CPI), collateral slash (halted, ADV-F-005) and
// rides resolve_dispute (the jury's resolver PDA, via jury finalize_panel).

import { SystemProgram, type PublicKey, type TransactionInstruction } from '@solana/web3.js';
import { RideParty } from './accounts.js';
import type { ProgramIds } from './config.js';
import { VOTE_DOMAIN } from './constants.js';
import { assertU64 } from './money.js';
import {
  assertBytes32,
  bondVault,
  casePda,
  claimsPda,
  collateralLockPda,
  collateralPda,
  collateralVault,
  configPda,
  escrowPda,
  eventAuthorityPda,
  escrowVault,
  listingFeeVault,
  juryResolverPda,
  listingPda,
  panelPda,
  poolPda,
  programDataPda,
  registryProfilePda,
  resolverPda,
  ridePda,
  rideVault,
  usdcAta,
  type Bytes32,
  type PanelRef,
} from './pda.js';
import { buildInstruction, type ProgramName } from './programs.js';

// ---------------------------------------------------------------- admin (every program but registry)

// Programs with an admin-controlled config (registry has none).
export type AdminProgram = Exclude<ProgramName, 'registry'>;

// Step 1 of an admin transfer: the current admin names the next admin (PublicKey.default cancels a
// pending proposal). Nothing changes until the proposed key calls accept_admin.
export function proposeAdminIx(
  program: AdminProgram,
  ids: ProgramIds,
  p: { admin: PublicKey; newAdmin: PublicKey },
): TransactionInstruction {
  return buildInstruction(program, ids, 'proposeAdmin', { newAdmin: p.newAdmin }, {
    admin: p.admin,
    config: configPda(ids[program]),
  });
}

// Step 2: the proposed admin signs and becomes the admin.
export function acceptAdminIx(program: AdminProgram, ids: ProgramIds, p: { newAdmin: PublicKey }): TransactionInstruction {
  return buildInstruction(program, ids, 'acceptAdmin', {}, { newAdmin: p.newAdmin, config: configPda(ids[program]) });
}

// Programs with a pause switch. The jury has none: a dispute that is already open must go on.
export type PausableProgram = Exclude<AdminProgram, 'jury'>;

// Pause blocks only entry actions of that program (see docs/architecture/escrow-state-machine.md
// section 11): escrow init/fund/accept, marketplace create/accept, collateral deposit, dispute
// open_case, rides book_ride. Exits, refunds, delivery, disputes and settlement are never paused.
export function setPausedIx(
  program: PausableProgram,
  ids: ProgramIds,
  p: { admin: PublicKey; paused: boolean },
): TransactionInstruction {
  return buildInstruction(program, ids, 'setPaused', { paused: p.paused }, { admin: p.admin, config: configPda(ids[program]) });
}

// ---------------------------------------------------------------- escrow

export interface EscrowRef {
  escrow: PublicKey;
  usdcMint: PublicKey;
}

export function escrowInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; usdcMint: PublicKey; admin: PublicKey },
): TransactionInstruction {
  return buildInstruction('escrow', ids, 'initializeConfig', { admin: p.admin }, {
    authority: p.authority,
    config: configPda(ids.escrow),
    usdcMint: p.usdcMint,
    program: ids.escrow,
    programData: programDataPda(ids.escrow),
  });
}

export interface InitEscrowParams {
  customer: PublicKey;
  usdcMint: PublicKey;
  orderId: Bytes32;
  listingId: Bytes32;
  orderHash: Bytes32;
  termsHash: Bytes32;
  amount: bigint;
  expectedAssistant: PublicKey;
}

export function initEscrowIx(ids: ProgramIds, p: InitEscrowParams): TransactionInstruction {
  const escrow = escrowPda(ids, p.orderId, p.customer);
  return buildInstruction(
    'escrow',
    ids,
    'initEscrow',
    {
      orderId: assertBytes32(p.orderId, 'orderId'),
      listingId: assertBytes32(p.listingId, 'listingId'),
      orderHash: assertBytes32(p.orderHash, 'orderHash'),
      termsHash: assertBytes32(p.termsHash, 'termsHash'),
      amount: assertU64(p.amount),
      expectedAssistant: p.expectedAssistant,
    },
    {
      customer: p.customer,
      config: configPda(ids.escrow),
      escrow,
      usdcMint: p.usdcMint,
      vaultUsdc: escrowVault(p.usdcMint, escrow),
    },
  );
}

export function fundEscrowIx(
  ids: ProgramIds,
  p: EscrowRef & { customer: PublicKey; customerUsdc?: PublicKey },
): TransactionInstruction {
  return buildInstruction('escrow', ids, 'fundEscrow', {}, {
    customer: p.customer,
    config: configPda(ids.escrow),
    escrow: p.escrow,
    customerUsdc: p.customerUsdc ?? usdcAta(p.usdcMint, p.customer),
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
  });
}

// Assistant accepts the funded escrow against their own listing (CPIs marketplace accept_listing;
// the listing fee is refunded to assistantUsdc).
export function acceptListingIx(
  ids: ProgramIds,
  p: EscrowRef & { assistant: PublicKey; listingId: Bytes32; assistantUsdc?: PublicKey },
): TransactionInstruction {
  const listing = listingPda(ids, p.listingId, p.assistant);
  return buildInstruction('escrow', ids, 'acceptListing', {}, {
    assistant: p.assistant,
    config: configPda(ids.escrow),
    escrow: p.escrow,
    listing,
    listingFeeVault: listingFeeVault(p.usdcMint, listing),
    assistantUsdc: p.assistantUsdc ?? usdcAta(p.usdcMint, p.assistant),
    marketplaceConfig: configPda(ids.marketplace),
    marketplaceEventAuthority: eventAuthorityPda(ids.marketplace),
    marketplaceProgram: ids.marketplace,
  });
}

export function markDeliveredIx(
  ids: ProgramIds,
  p: { assistant: PublicKey; escrow: PublicKey; deliverableHash: Bytes32 },
): TransactionInstruction {
  return buildInstruction(
    'escrow',
    ids,
    'markDelivered',
    { deliverableHash: assertBytes32(p.deliverableHash, 'deliverableHash') },
    { assistant: p.assistant, escrow: p.escrow },
  );
}

export function acceptDeliveryIx(
  ids: ProgramIds,
  p: EscrowRef & { customer: PublicKey; assistant: PublicKey; assistantUsdc?: PublicKey },
): TransactionInstruction {
  return buildInstruction('escrow', ids, 'acceptDelivery', {}, {
    customer: p.customer,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    assistantUsdc: p.assistantUsdc ?? usdcAta(p.usdcMint, p.assistant),
  });
}

export function finalizeOptimisticIx(
  ids: ProgramIds,
  p: EscrowRef & { cranker: PublicKey; assistant: PublicKey; assistantUsdc?: PublicKey },
): TransactionInstruction {
  return buildInstruction('escrow', ids, 'finalizeOptimistic', {}, {
    cranker: p.cranker,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    assistantUsdc: p.assistantUsdc ?? usdcAta(p.usdcMint, p.assistant),
  });
}

export function disputeDeliveryIx(ids: ProgramIds, p: { disputer: PublicKey; escrow: PublicKey }): TransactionInstruction {
  return buildInstruction('escrow', ids, 'disputeDelivery', {}, { disputer: p.disputer, escrow: p.escrow });
}

type CustomerPayout = EscrowRef & { customer: PublicKey; customerUsdc?: PublicKey };

export function cancelPreFundIx(ids: ProgramIds, p: CustomerPayout): TransactionInstruction {
  return buildInstruction('escrow', ids, 'cancelPreFund', {}, {
    customer: p.customer,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    customerUsdc: p.customerUsdc ?? usdcAta(p.usdcMint, p.customer),
  });
}

export function cancelPreProgressIx(ids: ProgramIds, p: CustomerPayout): TransactionInstruction {
  return buildInstruction('escrow', ids, 'cancelPreProgress', {}, {
    customer: p.customer,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    customerUsdc: p.customerUsdc ?? usdcAta(p.usdcMint, p.customer),
  });
}

export function reclaimExpiredIx(ids: ProgramIds, p: CustomerPayout): TransactionInstruction {
  return buildInstruction('escrow', ids, 'reclaimExpired', {}, {
    customer: p.customer,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    customerUsdc: p.customerUsdc ?? usdcAta(p.usdcMint, p.customer),
  });
}

export function expireDisputeIx(ids: ProgramIds, p: CustomerPayout & { cranker: PublicKey }): TransactionInstruction {
  return buildInstruction('escrow', ids, 'expireDispute', {}, {
    cranker: p.cranker,
    escrow: p.escrow,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    customerUsdc: p.customerUsdc ?? usdcAta(p.usdcMint, p.customer),
  });
}

// recipient: the party that was paid (assistant if Completed, customer if Refunded).
export function closeSettledIx(
  ids: ProgramIds,
  p: EscrowRef & { cranker: PublicKey; customer: PublicKey; recipient: PublicKey; recipientUsdc?: PublicKey },
): TransactionInstruction {
  return buildInstruction('escrow', ids, 'closeSettled', {}, {
    cranker: p.cranker,
    escrow: p.escrow,
    customer: p.customer,
    vaultUsdc: escrowVault(p.usdcMint, p.escrow),
    recipientUsdc: p.recipientUsdc ?? usdcAta(p.usdcMint, p.recipient),
  });
}

// ---------------------------------------------------------------- marketplace

export function marketplaceInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; usdcMint: PublicKey; admin: PublicKey; feeTreasury: PublicKey },
): TransactionInstruction {
  return buildInstruction('marketplace', ids, 'initializeConfig', { admin: p.admin, feeTreasury: p.feeTreasury }, {
    authority: p.authority,
    config: configPda(ids.marketplace),
    usdcMint: p.usdcMint,
    program: ids.marketplace,
    programData: programDataPda(ids.marketplace),
  });
}

export function marketplaceSetFeeTreasuryIx(
  ids: ProgramIds,
  p: { admin: PublicKey; feeTreasury: PublicKey },
): TransactionInstruction {
  return buildInstruction('marketplace', ids, 'setFeeTreasury', { feeTreasury: p.feeTreasury }, {
    admin: p.admin,
    config: configPda(ids.marketplace),
  });
}

export interface CreateListingParams {
  lister: PublicKey;
  usdcMint: PublicKey;
  listingId: Bytes32;
  title: string;
  termsHash: Bytes32;
  priceUsdcBase: bigint;
  durationSecs: bigint;
  listerUsdc?: PublicKey;
}

export function createListingIx(ids: ProgramIds, p: CreateListingParams): TransactionInstruction {
  const listing = listingPda(ids, p.listingId, p.lister);
  return buildInstruction(
    'marketplace',
    ids,
    'createListing',
    {
      listingId: assertBytes32(p.listingId, 'listingId'),
      title: p.title,
      termsHash: assertBytes32(p.termsHash, 'termsHash'),
      priceUsdcBase: assertU64(p.priceUsdcBase, 'priceUsdcBase'),
      durationSecs: p.durationSecs,
    },
    {
      lister: p.lister,
      config: configPda(ids.marketplace),
      listing,
      usdcMint: p.usdcMint,
      listerUsdc: p.listerUsdc ?? usdcAta(p.usdcMint, p.lister),
      feeVaultUsdc: listingFeeVault(p.usdcMint, listing),
    },
  );
}

export function cancelListingIx(
  ids: ProgramIds,
  p: { lister: PublicKey; usdcMint: PublicKey; listingId: Bytes32; listerUsdc?: PublicKey },
): TransactionInstruction {
  const listing = listingPda(ids, p.listingId, p.lister);
  return buildInstruction('marketplace', ids, 'cancelListing', {}, {
    lister: p.lister,
    listing,
    feeVaultUsdc: listingFeeVault(p.usdcMint, listing),
    listerUsdc: p.listerUsdc ?? usdcAta(p.usdcMint, p.lister),
  });
}

export function expireListingIx(
  ids: ProgramIds,
  p: { cranker: PublicKey; usdcMint: PublicKey; listingId: Bytes32; lister: PublicKey; feeTreasury: PublicKey; feeTreasuryUsdc?: PublicKey },
): TransactionInstruction {
  const listing = listingPda(ids, p.listingId, p.lister);
  return buildInstruction('marketplace', ids, 'expireListing', {}, {
    cranker: p.cranker,
    config: configPda(ids.marketplace),
    listing,
    lister: p.lister,
    feeVaultUsdc: listingFeeVault(p.usdcMint, listing),
    feeTreasuryUsdc: p.feeTreasuryUsdc ?? usdcAta(p.usdcMint, p.feeTreasury),
  });
}

// ---------------------------------------------------------------- collateral

export function collateralInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; usdcMint: PublicKey; admin: PublicKey },
): TransactionInstruction {
  return buildInstruction('collateral', ids, 'initializeConfig', { admin: p.admin }, {
    authority: p.authority,
    config: configPda(ids.collateral),
    usdcMint: p.usdcMint,
    program: ids.collateral,
    programData: programDataPda(ids.collateral),
  });
}

export function initCollateralIx(ids: ProgramIds, p: { assistant: PublicKey; usdcMint: PublicKey }): TransactionInstruction {
  const collateral = collateralPda(ids, p.assistant);
  return buildInstruction('collateral', ids, 'initCollateral', {}, {
    assistant: p.assistant,
    config: configPda(ids.collateral),
    collateral,
    usdcMint: p.usdcMint,
    vaultUsdc: collateralVault(p.usdcMint, collateral),
  });
}

type CollateralMove = { assistant: PublicKey; usdcMint: PublicKey; amount: bigint; assistantUsdc?: PublicKey };

export function depositCollateralIx(ids: ProgramIds, p: CollateralMove): TransactionInstruction {
  const collateral = collateralPda(ids, p.assistant);
  return buildInstruction('collateral', ids, 'deposit', { amount: assertU64(p.amount) }, {
    assistant: p.assistant,
    config: configPda(ids.collateral),
    collateral,
    assistantUsdc: p.assistantUsdc ?? usdcAta(p.usdcMint, p.assistant),
    vaultUsdc: collateralVault(p.usdcMint, collateral),
  });
}

export function withdrawCollateralIx(ids: ProgramIds, p: CollateralMove): TransactionInstruction {
  const collateral = collateralPda(ids, p.assistant);
  return buildInstruction('collateral', ids, 'withdraw', { amount: assertU64(p.amount) }, {
    assistant: p.assistant,
    collateral,
    vaultUsdc: collateralVault(p.usdcMint, collateral),
    assistantUsdc: p.assistantUsdc ?? usdcAta(p.usdcMint, p.assistant),
  });
}

// ---------------------------------------------------------------- dispute

export function disputeInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; usdcMint: PublicKey; admin: PublicKey; mediator: PublicKey },
): TransactionInstruction {
  return buildInstruction('dispute', ids, 'initializeConfig', { admin: p.admin, mediator: p.mediator }, {
    authority: p.authority,
    config: configPda(ids.dispute),
    usdcMint: p.usdcMint,
    program: ids.dispute,
    programData: programDataPda(ids.dispute),
  });
}

export function setMediatorIx(ids: ProgramIds, p: { admin: PublicKey; mediator: PublicKey }): TransactionInstruction {
  return buildInstruction('dispute', ids, 'setMediator', { mediator: p.mediator }, {
    admin: p.admin,
    config: configPda(ids.dispute),
  });
}

// assistant: the escrow's assistant (its collateral PDA is passed; locked only if it exists).
export function openCaseIx(
  ids: ProgramIds,
  p: EscrowRef & { opener: PublicKey; assistant: PublicKey; bondAmount: bigint; openerUsdc?: PublicKey },
): TransactionInstruction {
  const caseKey = casePda(ids, p.escrow);
  const collateral = collateralPda(ids, p.assistant);
  return buildInstruction('dispute', ids, 'openCase', { bondAmount: assertU64(p.bondAmount, 'bondAmount') }, {
    opener: p.opener,
    config: configPda(ids.dispute),
    escrow: p.escrow,
    case: caseKey,
    usdcMint: p.usdcMint,
    openerUsdc: p.openerUsdc ?? usdcAta(p.usdcMint, p.opener),
    bondVaultUsdc: bondVault(p.usdcMint, caseKey),
    resolver: resolverPda(ids),
    assistantCollateral: collateral,
    collateralVault: collateralVault(p.usdcMint, collateral),
    collateralLock: collateralLockPda(ids, collateral, caseKey),
    collateralEventAuthority: eventAuthorityPda(ids.collateral),
    collateralProgram: ids.collateral,
  });
}

export function submitEvidenceIx(
  ids: ProgramIds,
  p: { submitter: PublicKey; escrow: PublicKey; evidenceHash: Bytes32 },
): TransactionInstruction {
  return buildInstruction(
    'dispute',
    ids,
    'submitEvidence',
    { evidenceHash: assertBytes32(p.evidenceHash, 'evidenceHash') },
    { submitter: p.submitter, case: casePda(ids, p.escrow) },
  );
}

// collateral: the case's locked collateral account (Case.collateral), or null when none was locked.
export interface RuleParams extends EscrowRef {
  mediator: PublicKey;
  opener: PublicKey;
  refundCustomer: boolean;
  winner: PublicKey;
  collateral: PublicKey | null;
  winnerUsdc?: PublicKey;
}

export function ruleIx(ids: ProgramIds, p: RuleParams): TransactionInstruction {
  const caseKey = casePda(ids, p.escrow);
  return buildInstruction('dispute', ids, 'rule', { refundCustomer: p.refundCustomer }, {
    mediator: p.mediator,
    config: configPda(ids.dispute),
    case: caseKey,
    opener: p.opener,
    escrow: p.escrow,
    escrowVaultUsdc: escrowVault(p.usdcMint, p.escrow),
    winnerUsdc: p.winnerUsdc ?? usdcAta(p.usdcMint, p.winner),
    bondVaultUsdc: bondVault(p.usdcMint, caseKey),
    resolver: resolverPda(ids),
    assistantCollateral: p.collateral,
    collateralLock: p.collateral ? collateralLockPda(ids, p.collateral, caseKey) : null,
    escrowEventAuthority: eventAuthorityPda(ids.escrow),
    collateralEventAuthority: eventAuthorityPda(ids.collateral),
    escrowProgram: ids.escrow,
    collateralProgram: ids.collateral,
  });
}

export function closeExpiredCaseIx(
  ids: ProgramIds,
  p: EscrowRef & { cranker: PublicKey; opener: PublicKey; collateral: PublicKey | null; openerUsdc?: PublicKey },
): TransactionInstruction {
  const caseKey = casePda(ids, p.escrow);
  return buildInstruction('dispute', ids, 'closeExpiredCase', {}, {
    cranker: p.cranker,
    case: caseKey,
    opener: p.opener,
    openerUsdc: p.openerUsdc ?? usdcAta(p.usdcMint, p.opener),
    bondVaultUsdc: bondVault(p.usdcMint, caseKey),
    resolver: resolverPda(ids),
    assistantCollateral: p.collateral,
    collateralLock: p.collateral ? collateralLockPda(ids, p.collateral, caseKey) : null,
    collateralEventAuthority: eventAuthorityPda(ids.collateral),
    collateralProgram: ids.collateral,
  });
}

// ---------------------------------------------------------------- registry

export function registerAssistantIx(
  ids: ProgramIds,
  p: { assistant: PublicKey; metadataHash: Bytes32 },
): TransactionInstruction {
  return buildInstruction(
    'registry',
    ids,
    'registerAssistant',
    { metadataHash: assertBytes32(p.metadataHash, 'metadataHash') },
    { assistant: p.assistant, profile: registryProfilePda(ids, p.assistant) },
  );
}

export function updateProfileIx(
  ids: ProgramIds,
  p: { assistant: PublicKey; metadataHash: Bytes32; active: boolean },
): TransactionInstruction {
  return buildInstruction(
    'registry',
    ids,
    'updateProfile',
    { metadataHash: assertBytes32(p.metadataHash, 'metadataHash'), active: p.active },
    { assistant: p.assistant, profile: registryProfilePda(ids, p.assistant) },
  );
}

// ---------------------------------------------------------------- rides

export function ridesInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; usdcMint: PublicKey; admin: PublicKey },
): TransactionInstruction {
  return buildInstruction('rides', ids, 'initializeConfig', { admin: p.admin }, {
    authority: p.authority,
    config: configPda(ids.rides),
    usdcMint: p.usdcMint,
    program: ids.rides,
    programData: programDataPda(ids.rides),
  });
}

// payer: pays the rent and gets it back from close_ride; the rider signs but needs no SOL.
// termsHash: sha256(32 random bytes || the agreed terms). Without the random bytes, an address or
// a time could be guessed from it.
export interface BookRideParams {
  payer: PublicKey;
  rider: PublicKey;
  driver: PublicKey;
  usdcMint: PublicKey;
  rideId: Bytes32;
  fare: bigint;
  termsHash: Bytes32;
  riderUsdc?: PublicKey;
}

export function bookRideIx(ids: ProgramIds, p: BookRideParams): TransactionInstruction {
  const ride = ridePda(ids, p.rider, p.rideId);
  return buildInstruction(
    'rides',
    ids,
    'bookRide',
    {
      rideId: assertBytes32(p.rideId, 'rideId'),
      driver: p.driver,
      fare: assertU64(p.fare, 'fare'),
      termsHash: assertBytes32(p.termsHash, 'termsHash'),
    },
    {
      payer: p.payer,
      rider: p.rider,
      config: configPda(ids.rides),
      ride,
      usdcMint: p.usdcMint,
      riderUsdc: p.riderUsdc ?? usdcAta(p.usdcMint, p.rider),
      vaultUsdc: rideVault(p.usdcMint, ride),
    },
  );
}

// fare and termsHash: what the driver was shown, not what the ride account says now. The program
// compares the two.
export function acceptRideIx(
  ids: ProgramIds,
  p: { driver: PublicKey; ride: PublicKey; fare: bigint; termsHash: Bytes32 },
): TransactionInstruction {
  return buildInstruction(
    'rides',
    ids,
    'acceptRide',
    { fare: assertU64(p.fare, 'fare'), termsHash: assertBytes32(p.termsHash, 'termsHash') },
    { signer: p.driver, ride: p.ride },
  );
}

export type RideSigner = { signer: PublicKey; ride: PublicKey };

// Rider, or the driver once he has accepted, before the trip starts: full refund. A driver who has
// arrived must wait 10 minutes first.
export function cancelRideIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'cancelRide', {}, p);
}
// Anyone, once a ride that never started has run out of time: full refund.
export function expireRideIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'expireRide', {}, p);
}
// Driver.
export function markArrivedIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'markArrived', {}, p);
}
// Rider.
export function startTripIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'startTrip', {}, p);
}
// Rider or driver; anyone 12 hours after the start. The trip then counts as ended at that time,
// however late this is sent; to object, send openRideDisputeIx in the same transaction.
export function endTripIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'endTrip', {}, p);
}
// Rider: the driver is owed the whole fare.
export function confirmRideIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'confirm', {}, p);
}
// Anyone, when nobody objected in time.
export function finalizeRideIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'finalize', {}, p);
}
// Rider or driver. asked: how much the signer wants the rider to get back, more than 0. A report
// that asks for nothing is a note for the app and is refused here.
export function openRideDisputeIx(ids: ProgramIds, p: RideSigner & { asked: bigint }): TransactionInstruction {
  return buildInstruction('rides', ids, 'openDispute', { asked: assertU64(p.asked, 'asked') }, { signer: p.signer, ride: p.ride });
}
// Rider or driver. refund: how much goes back to the rider.
export function makeOfferIx(ids: ProgramIds, p: RideSigner & { refund: bigint }): TransactionInstruction {
  return buildInstruction('rides', ids, 'makeOffer', { refund: assertU64(p.refund, 'refund') }, { signer: p.signer, ride: p.ride });
}
// The other side. refund: the offer the signer was shown; refused if it has changed since.
export function acceptOfferIx(ids: ProgramIds, p: RideSigner & { refund: bigint }): TransactionInstruction {
  return buildInstruction('rides', ids, 'acceptOffer', { refund: assertU64(p.refund, 'refund') }, { signer: p.signer, ride: p.ride });
}
// Rider or driver, until the dispute is settled: the other side gets the whole fare.
export function concedeRideIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'concede', {}, p);
}
// Rider or driver; anyone after 24 hours without agreement. Ends the offers. The jury can
// draw a panel an hour after those 24 (drawPanelIx); without a verdict the 7-day fallback decides.
export function askPanelIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'askPanel', {}, p);
}
// Anyone, 7 days after the dispute was opened: the rider gets the highest refund the driver ever
// offered (nothing if there was none), the driver the rest.
export function expireRideDisputeIx(ids: ProgramIds, p: RideSigner): TransactionInstruction {
  return buildInstruction('rides', ids, 'expireDispute', {}, p);
}

// Pays one side what it is owed. Anyone may send it to that side's ATA (payee); the side itself, as
// signer, may name another of its own token accounts. 30 days after the ride was settled anyone may
// do that, for a side that signed its ATA over to somebody else. If it owns no other token account,
// create one with the payee as owner in the same transaction.
export function payOutRideIx(
  ids: ProgramIds,
  p: RideSigner & { usdcMint: PublicKey; to: RideParty; payee: PublicKey; destination?: PublicKey },
): TransactionInstruction {
  const to = p.to === RideParty.Rider ? { rider: {} } : { driver: {} };
  return buildInstruction('rides', ids, 'payOut', { to }, {
    signer: p.signer,
    ride: p.ride,
    vaultUsdc: rideVault(p.usdcMint, p.ride),
    destination: p.destination ?? usdcAta(p.usdcMint, p.payee),
  });
}

// Anyone, once both sides are paid. payerUsdc is needed only if somebody sent tokens to the vault.
export function closeRideIx(
  ids: ProgramIds,
  p: RideSigner & { usdcMint: PublicKey; payer: PublicKey; payerUsdc?: PublicKey },
): TransactionInstruction {
  return buildInstruction('rides', ids, 'closeRide', {}, {
    signer: p.signer,
    ride: p.ride,
    payer: p.payer,
    vaultUsdc: rideVault(p.usdcMint, p.ride),
    payerUsdc: p.payerUsdc ?? null,
  });
}

// ---------------------------------------------------------------- jury

// The first approver signs too. Nobody but the approver can ever name another one.
export function juryInitializeConfigIx(
  ids: ProgramIds,
  p: { authority: PublicKey; admin: PublicKey; operator: PublicKey; approver: PublicKey },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'initializeConfig', { admin: p.admin, operator: p.operator }, {
    authority: p.authority,
    approver: p.approver,
    config: configPda(ids.jury),
    program: ids.jury,
    programData: programDataPda(ids.jury),
  });
}

// Step 1 of a change of operator; PublicKey.default cancels. The current operator stays until step 2.
export function proposeOperatorIx(ids: ProgramIds, p: { admin: PublicKey; newOperator: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'proposeOperator', { newOperator: p.newOperator }, { admin: p.admin, config: configPda(ids.jury) });
}

// Step 2, signed by the proposed key. A seated reviewer who accepts gives up a vote not yet cast.
export function acceptOperatorIx(ids: ProgramIds, p: { newOperator: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'acceptOperator', {}, { newOperator: p.newOperator, config: configPda(ids.jury) });
}

// Step 1 of a change of approver, by the current one; PublicKey.default cancels.
export function proposeApproverIx(ids: ProgramIds, p: { approver: PublicKey; newApprover: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'proposeApprover', { newApprover: p.newApprover }, { approver: p.approver, config: configPda(ids.jury) });
}

// Step 2, signed by the proposed key. Refused for the operator and the admin.
export function acceptApproverIx(ids: ProgramIds, p: { newApprover: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'acceptApprover', {}, { newApprover: p.newApprover, config: configPda(ids.jury) });
}

// The lists. The operator starts a draft, adds both lists and submits it; from then on it cannot
// change. The approver signs its content, and it takes effect. epoch: JuryConfig.poolsPosted. payer: pays the rent of the lists (about 0.45 SOL for 1,000
// people) and gets it back from close_pool.
export function startPoolIx(ids: ProgramIds, p: { payer: PublicKey; operator: PublicKey; epoch: bigint }): TransactionInstruction {
  return buildInstruction('jury', ids, 'startPool', {}, {
    payer: p.payer,
    operator: p.operator,
    config: configPda(ids.jury),
    pool: poolPda(ids, p.epoch),
  });
}

// The lists posted before those of `epoch`. There are none before the first.
const previousPool = (ids: ProgramIds, epoch: bigint): PublicKey | null => (epoch === 0n ? null : poolPda(ids, epoch - 1n));

// As many as fit into a transaction next to two signatures.
export const POOL_KEYS_PER_IX = 20;

// One instruction per transaction: all riders, then all drivers, each sorted as the program wants it.
export function addToPoolIxs(
  ids: ProgramIds,
  p: { payer: PublicKey; operator: PublicKey; epoch: bigint; riders: readonly PublicKey[]; drivers: readonly PublicKey[] },
): TransactionInstruction[] {
  const accounts = {
    payer: p.payer,
    operator: p.operator,
    config: configPda(ids.jury),
    pool: poolPda(ids, p.epoch),
    previous: previousPool(ids, p.epoch),
  };
  const add = (list: 'riders' | 'drivers') => {
    const keys = [...p[list]].sort(compareKeys);
    if (keys.some((key, i) => i > 0 && key.equals(keys[i - 1]))) throw new Error(`${list}: somebody is listed twice`);
    const calls: TransactionInstruction[] = [];
    for (let i = 0; i < keys.length; i += POOL_KEYS_PER_IX) {
      const args = { list: { [list]: {} }, keys: keys.slice(i, i + POOL_KEYS_PER_IX) };
      calls.push(buildInstruction('jury', ids, 'addToPool', args, accounts));
    }
    return calls;
  };
  return [...add('riders'), ...add('drivers')];
}

function compareKeys(a: PublicKey, b: PublicKey): number {
  const [x, y] = [a.toBytes(), b.toBytes()];
  const i = x.findIndex((byte, at) => byte !== y[at]);
  return i < 0 ? 0 : x[i] - y[i];
}

// eligibility: SHA-256 of the published statement of who may be a reviewer.
export function submitPoolIx(ids: ProgramIds, p: { operator: PublicKey; epoch: bigint; eligibility: Bytes32 }): TransactionInstruction {
  return buildInstruction('jury', ids, 'submitPool', { eligibility: assertBytes32(p.eligibility, 'eligibility') }, {
    operator: p.operator,
    config: configPda(ids.jury),
    pool: poolPda(ids, p.epoch),
    previous: previousPool(ids, p.epoch),
  });
}

// content: from BlockAssistClient.reviewSubmittedPool, or SHA-256 of poolContentBytes.
export function approvePoolIx(ids: ProgramIds, p: { approver: PublicKey; epoch: bigint; content: Bytes32 }): TransactionInstruction {
  return buildInstruction('jury', ids, 'approvePool', { content: assertBytes32(p.content, 'content') }, {
    approver: p.approver,
    config: configPda(ids.jury),
    pool: poolPda(ids, p.epoch),
    previous: previousPool(ids, p.epoch),
  });
}

// draft: the operator throws it away. Otherwise anyone, oldest first, 30 days after the next lists
// took over. payer: PoolAccount.payer.
export function closePoolIx(
  ids: ProgramIds,
  p: { signer: PublicKey; epoch: bigint; payer: PublicKey; draft?: boolean },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'closePool', {}, {
    signer: p.signer,
    config: configPda(ids.jury),
    pool: poolPda(ids, p.epoch),
    nextPool: p.draft ? null : poolPda(ids, p.epoch + 1n),
    payer: p.payer,
  });
}

// Anyone. Who is invited follows from the ride, the lists and the beacon; the caller only decides
// whether to submit it. signature: the 64 bytes drand published for that beacon. pool: the lists that
// apply (BlockAssistClient.drawPanel finds them); nextPool only if newer ones exist. payer: pays the
// panel's rent and gets it back from close_panel. The transaction needs DRAW_COMPUTE_UNITS.
export function drawPanelIx(
  ids: ProgramIds,
  p: PanelRef & { payer: PublicKey; signature: Uint8Array; pool: bigint; nextPool: bigint | null },
): TransactionInstruction {
  if (p.signature.length !== 64) throw new Error(`a beacon signature has 64 bytes, got ${p.signature.length}`);
  return buildInstruction('jury', ids, 'drawPanel', { round: p.round, signature: p.signature }, {
    payer: p.payer,
    config: configPda(ids.jury),
    ride: p.ride,
    pool: poolPda(ids, p.pool),
    nextPool: p.nextPool === null ? null : poolPda(ids, p.nextPool),
    previous: p.round === 0 ? null : panelPda(ids, { ...p, round: p.round - 1 }),
    panel: panelPda(ids, p),
  });
}

// Within 12 hours of the draw. payer: pays for the reviewer's record of claims (once).
export function claimSeatIx(ids: ProgramIds, p: PanelRef & { payer: PublicKey; reviewer: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'claimSeat', {}, {
    payer: p.payer,
    reviewer: p.reviewer,
    config: configPda(ids.jury),
    panel: panelPda(ids, p),
    claims: claimsPda(ids, p.reviewer),
  });
}

// Anyone, after the 12 hours.
export function seatPanelIx(ids: ProgramIds, p: PanelRef & { signer: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'seatPanel', {}, { signer: p.signer, panel: panelPda(ids, p) });
}

// Anyone: a claim that led to no seat, or whose dispute has ended, stops counting towards the
// reviewer's limits. ride: the panel's; null if the panel's account is gone.
// BlockAssistClient.releaseClaims finds the claims that can go.
export function releaseClaimIx(
  ids: ProgramIds,
  p: { signer: PublicKey; reviewer: PublicKey; panel: PublicKey; ride: PublicKey | null },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'releaseClaim', {}, {
    signer: p.signer,
    panel: p.panel,
    ride: p.ride ?? SystemProgram.programId,
    claims: claimsPda(ids, p.reviewer),
  });
}

// Anyone, once every claim in the record is 30 days old. payer: ClaimsAccount.payer.
export function closeClaimsIx(
  ids: ProgramIds,
  p: { signer: PublicKey; reviewer: PublicKey; payer: PublicKey },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'closeClaims', {}, { signer: p.signer, claims: claimsPda(ids, p.reviewer), payer: p.payer });
}

// The bytes whose SHA-256 is the sealed vote. salt: 32 fresh random bytes, kept until the vote is
// opened; without it the vote cannot be opened, and a guessable one gives the vote away.
export function voteCommitmentBytes(
  ids: ProgramIds,
  p: PanelRef & { reviewer: PublicKey; vote: number; salt: Bytes32 },
): Uint8Array {
  return Uint8Array.from([
    ...new TextEncoder().encode(VOTE_DOMAIN),
    ...panelPda(ids, p).toBytes(),
    p.round,
    ...p.reviewer.toBytes(),
    p.vote,
    ...assertBytes32(p.salt, 'salt'),
  ]);
}

export function commitVoteIx(
  ids: ProgramIds,
  p: PanelRef & { reviewer: PublicKey; commitment: Bytes32 },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'commitVote', { commitment: assertBytes32(p.commitment, 'commitment') }, {
    reviewer: p.reviewer,
    config: configPda(ids.jury),
    panel: panelPda(ids, p),
  });
}

// Anyone who knows the salt, after voting has ended.
export function openVoteIx(
  ids: ProgramIds,
  p: PanelRef & { signer: PublicKey; seat: number; vote: number; salt: Bytes32 },
): TransactionInstruction {
  return buildInstruction('jury', ids, 'openVote', { seat: p.seat, vote: p.vote, salt: assertBytes32(p.salt, 'salt') }, {
    signer: p.signer,
    panel: panelPda(ids, p),
  });
}

// Anyone: settles the ride by the median of the opened votes.
export function finalizePanelIx(ids: ProgramIds, p: PanelRef & { signer: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'finalizePanel', {}, {
    signer: p.signer,
    ride: p.ride,
    panel: panelPda(ids, p),
    resolver: juryResolverPda(ids),
    ridesEventAuthority: eventAuthorityPda(ids.rides),
    ridesProgram: ids.rides,
  });
}

// Anyone, once the dispute is over, also if the ride is closed or booked again. payer: Panel.payer.
export function closePanelIx(ids: ProgramIds, p: PanelRef & { signer: PublicKey; payer: PublicKey }): TransactionInstruction {
  return buildInstruction('jury', ids, 'closePanel', {}, {
    signer: p.signer,
    panel: panelPda(ids, p),
    ride: p.ride,
    payer: p.payer,
  });
}
