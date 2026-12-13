import type { BlockAssistClient } from '@blockassist/sdk';
import { Message, PublicKey, Transaction, TransactionMessage, type TransactionInstruction } from '@solana/web3.js';
import bs58 from 'bs58';
import { toHex } from './format';

export interface RulingPlan {
  instructions: TransactionInstruction[];
  winner: PublicKey;
}

// Always the SDK flow: createIdempotent ATA for the winner (paid by the mediator) + dispute rule.
export async function planRuling(
  client: BlockAssistClient,
  p: { mediator: PublicKey; escrow: PublicKey; refundCustomer: boolean },
): Promise<RulingPlan> {
  const r = await client.rule(p);
  return { instructions: r.instructions, winner: r.winner };
}

export interface ExportedInstruction {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  dataBase58: string;
  dataHex: string;
}

export interface SquadsExport {
  vault: string;
  recentBlockhash: string;
  instructions: ExportedInstruction[];
  // bs58 of the compiled legacy message (payer = vault): what Squads' "import transaction" and
  // vaultTransactionCreate(transactionMessage) take. Nothing is signed.
  messageBase58: string;
  // bs58 of an unsigned legacy transaction wrapping the same message (for tools that want a tx).
  transactionBase58: string;
}

// Placeholder blockhash for offline export. Squads re-wraps the message in its own vault transaction,
// so the blockhash inside the proposal message is not used for execution.
export const OFFLINE_BLOCKHASH = PublicKey.default.toBase58();

export function exportForSquads(instructions: readonly TransactionInstruction[], vault: PublicKey, recentBlockhash = OFFLINE_BLOCKHASH): SquadsExport {
  const message = new TransactionMessage({ payerKey: vault, recentBlockhash, instructions: [...instructions] }).compileToLegacyMessage();
  const tx = Transaction.populate(message);
  return {
    vault: vault.toBase58(),
    recentBlockhash,
    instructions: instructions.map((ix) => ({
      programId: ix.programId.toBase58(),
      accounts: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
      dataBase58: bs58.encode(ix.data),
      dataHex: toHex(ix.data),
    })),
    messageBase58: bs58.encode(message.serialize()),
    transactionBase58: bs58.encode(tx.serialize({ requireAllSignatures: false, verifySignatures: false })),
  };
}

// Inverse of exportForSquads().messageBase58: what a reviewer (or the test) decodes to check a proposal.
export function decodeSquadsMessage(messageBase58: string): { payer: PublicKey; instructions: TransactionInstruction[] } {
  const message = Message.from(bs58.decode(messageBase58));
  const decompiled = TransactionMessage.decompile(message);
  return { payer: decompiled.payerKey, instructions: decompiled.instructions };
}

export function sameInstruction(a: TransactionInstruction, b: TransactionInstruction): boolean {
  return (
    a.programId.equals(b.programId) &&
    Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0 &&
    a.keys.length === b.keys.length &&
    a.keys.every((k, i) => k.pubkey.equals(b.keys[i].pubkey) && k.isSigner === b.keys[i].isSigner && k.isWritable === b.keys[i].isWritable)
  );
}
