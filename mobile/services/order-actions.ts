import { MAX_TITLE_LEN, randomBytes32, type BlockAssistClient } from '@blockassist/sdk';
import { PublicKey } from '@solana/web3.js';
import { bytesToHex, hexToBytes } from '../lib/base58';
import { canonicalJson, sha256 } from '../lib/hash';
import type { Listing } from '../types';
import type { TxSigner } from './wallet-signer';

export type FlowClient = Pick<
  BlockAssistClient,
  | 'createListing'
  | 'cancelListing'
  | 'createAndFundEscrow'
  | 'cancelPreProgress'
  | 'acceptListing'
  | 'markDelivered'
  | 'acceptDelivery'
  | 'disputeDelivery'
  | 'openCase'
  | 'submitEvidence'
  | 'depositCollateral'
  | 'withdrawCollateral'
>;

export type ListingInput = { title: string; description: string; city: string; priceUsdcBase: bigint };

export type OrderDetails = { v: 1; listing: string; notes: string };
export type OrderDetailsRow = { order_id: string; order_hash: string; details: OrderDetails };

export type ListingDetails = { v: 1; title: string; description: string; city: string; priceUsdcBase: string };
export type ListingDetailsRow = { listing_pda: string; terms_hash: string; details: ListingDetails };

export const listingDetails = (i: ListingInput): ListingDetails => ({
  v: 1,
  title: i.title.trim(),
  description: i.description.trim(),
  city: i.city.trim(),
  priceUsdcBase: i.priceUsdcBase.toString(),
});

// terms_hash on-chain = sha256 of the canonical details JSON (stored off-chain in listing_details).
export const listingTermsHash = (d: ListingDetails): Uint8Array => sha256(canonicalJson(d));

export const orderDetailsHash = (d: OrderDetails): Uint8Array => sha256(canonicalJson(d));

function positive(amount: bigint, what: string): bigint {
  if (amount <= 0n) throw new Error(`${what} must be greater than zero`);
  return amount;
}

// Every user action = one SDK flow (instructions only) + one wallet-signed transaction.
export class OrderActions {
  constructor(
    private readonly client: FlowClient,
    private readonly signer: TxSigner,
  ) {}

  private get me(): PublicKey {
    return this.signer.publicKey;
  }

  async createListing(
    input: ListingInput,
    persistDetails?: (row: ListingDetailsRow) => Promise<void>,
  ): Promise<{ signature: string; listing: string; listingIdHex: string }> {
    const details = listingDetails(input);
    if (details.title.length < 3 || new TextEncoder().encode(details.title).length > MAX_TITLE_LEN) {
      throw new Error(`title must be 3 to ${MAX_TITLE_LEN} bytes`);
    }
    const termsHash = listingTermsHash(details);
    const r = await this.client.createListing({
      lister: this.me,
      title: details.title,
      termsHash,
      priceUsdcBase: positive(input.priceUsdcBase, 'price'),
    });
    if (persistDetails) await persistDetails({ listing_pda: r.listing.toBase58(), terms_hash: bytesToHex(termsHash), details });
    const signature = await this.signer.signAndSend(r.instructions);
    return { signature, listing: r.listing.toBase58(), listingIdHex: bytesToHex(r.listingId) };
  }

  async cancelListing(listingIdHex: string): Promise<string> {
    const r = await this.client.cancelListing({ lister: this.me, listingId: hexToBytes(listingIdHex) });
    return this.signer.signAndSend(r.instructions);
  }

  // Customer: init_escrow + fund_escrow for the listing's exact price. The off-chain details are saved
  // first (their sha256 is the on-chain order_hash), so the assistant can read them once funded.
  async placeOrder(
    listing: Pick<Listing, 'pda' | 'lister' | 'listingIdHex' | 'termsHashHex' | 'priceUsdcBase'>,
    notes: string,
    persistDetails?: (row: OrderDetailsRow) => Promise<void>,
  ): Promise<{ signature: string; escrow: string; orderIdHex: string }> {
    if (listing.lister === this.me.toBase58()) throw new Error('you cannot order your own listing');
    const details: OrderDetails = { v: 1, listing: listing.pda, notes: notes.trim() };
    const orderHash = orderDetailsHash(details);
    const orderId = randomBytes32();
    const r = await this.client.createAndFundEscrow({
      customer: this.me,
      lister: new PublicKey(listing.lister),
      listingId: hexToBytes(listing.listingIdHex),
      orderHash,
      termsHash: hexToBytes(listing.termsHashHex),
      amount: positive(listing.priceUsdcBase, 'amount'),
      orderId,
    });
    const orderIdHex = bytesToHex(r.orderId);
    if (persistDetails) await persistDetails({ order_id: orderIdHex, order_hash: bytesToHex(orderHash), details });
    const signature = await this.signer.signAndSend(r.instructions);
    return { signature, escrow: r.escrow.toBase58(), orderIdHex };
  }

  async cancel(escrow: string): Promise<string> {
    const r = await this.client.cancelPreProgress({ customer: this.me, escrow: new PublicKey(escrow) });
    return this.signer.signAndSend(r.instructions);
  }

  async acceptOrder(escrow: string): Promise<string> {
    const r = await this.client.acceptListing({ assistant: this.me, escrow: new PublicKey(escrow) });
    return this.signer.signAndSend(r.instructions);
  }

  async markDelivered(escrow: string, deliverableHash: Uint8Array): Promise<string> {
    const r = await this.client.markDelivered({ assistant: this.me, escrow: new PublicKey(escrow), deliverableHash });
    return this.signer.signAndSend(r.instructions);
  }

  async acceptDelivery(escrow: string): Promise<string> {
    const r = await this.client.acceptDelivery({ customer: this.me, escrow: new PublicKey(escrow) });
    return this.signer.signAndSend(r.instructions);
  }

  async disputeDelivery(escrow: string): Promise<string> {
    const r = await this.client.disputeDelivery({ disputer: this.me, escrow: new PublicKey(escrow) });
    return this.signer.signAndSend(r.instructions);
  }

  async openCase(escrow: string, bondAmount?: bigint): Promise<{ signature: string; case: string }> {
    const r = await this.client.openCase({ opener: this.me, escrow: new PublicKey(escrow), bondAmount });
    const signature = await this.signer.signAndSend(r.instructions);
    return { signature, case: r.case.toBase58() };
  }

  async submitEvidence(escrow: string, evidenceHash: Uint8Array): Promise<string> {
    const r = await this.client.submitEvidence({ submitter: this.me, escrow: new PublicKey(escrow), evidenceHash });
    return this.signer.signAndSend(r.instructions);
  }

  async depositCollateral(amount: bigint): Promise<string> {
    const r = await this.client.depositCollateral({ assistant: this.me, amount: positive(amount, 'amount') });
    return this.signer.signAndSend(r.instructions);
  }

  async withdrawCollateral(amount: bigint): Promise<string> {
    const r = await this.client.withdrawCollateral({ assistant: this.me, amount: positive(amount, 'amount') });
    return this.signer.signAndSend(r.instructions);
  }
}
