import { Keypair } from '@solana/web3.js';
import type { CaseSummary } from '../src/lib/sla';

export const NOW = 1_800_000_000;
export const HOUR = 3600;
export const DAY = 24 * HOUR;

export const wallets = {
  customer: Keypair.generate().publicKey.toBase58(),
  assistant: Keypair.generate().publicKey.toBase58(),
  mediator: Keypair.generate().publicKey.toBase58(),
  stranger: Keypair.generate().publicKey.toBase58(),
};

export function makeCase(over: Partial<CaseSummary> = {}): CaseSummary {
  return {
    escrow: Keypair.generate().publicKey.toBase58(),
    orderUuid: null,
    customer: wallets.customer,
    assistant: wallets.assistant,
    opener: wallets.customer,
    amountBase: 25_000_000n,
    bondBase: 10_000_000n,
    disputedAt: NOW - 3 * DAY,
    openedAt: NOW - 3 * DAY,
    evidenceDeadline: NOW - 1 * DAY,
    rulingDeadline: NOW + 11 * DAY,
    customerEvidence: 'a'.repeat(64),
    assistantEvidence: null,
    source: 'chain',
    ...over,
  };
}
