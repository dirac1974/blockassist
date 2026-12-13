import { Transaction, TransactionInstruction, type Connection } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { newKey } from '../../test-support/chain-fixtures';
import { TxFailedError, createPrivySigner, type SolanaProviderLike } from '../wallet-signer';

const BLOCKHASH = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi';

function setup(err: unknown = null) {
  const connection = {
    getLatestBlockhash: vi.fn(async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 99 })),
    confirmTransaction: vi.fn(async () => ({ context: { slot: 1 }, value: { err } })),
  };
  const requests: Array<{ method: string; params: { transaction: Transaction; connection: unknown } }> = [];
  const provider: SolanaProviderLike = {
    request: vi.fn(async (req) => {
      requests.push(req);
      return { signature: 'SIG' };
    }),
  };
  return { connection, provider, requests };
}

describe('createPrivySigner', () => {
  const wallet = newKey();
  const ix = new TransactionInstruction({ programId: newKey(), keys: [{ pubkey: wallet, isSigner: true, isWritable: true }], data: Buffer.from([7]) });

  it('builds one transaction (fee payer = wallet, fresh blockhash), sends it via Privy signAndSendTransaction and confirms it', async () => {
    const { connection, provider, requests } = setup();
    const signer = createPrivySigner(wallet.toBase58(), async () => provider, connection as unknown as Connection);
    expect(await signer.signAndSend([ix])).toBe('SIG');
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('signAndSendTransaction');
    const tx = requests[0].params.transaction;
    expect(tx.feePayer?.equals(wallet)).toBe(true);
    expect(tx.recentBlockhash).toBe(BLOCKHASH);
    expect(tx.instructions).toEqual([ix]);
    expect(requests[0].params.connection).toBe(connection);
    expect(connection.confirmTransaction).toHaveBeenCalledWith({ signature: 'SIG', blockhash: BLOCKHASH, lastValidBlockHeight: 99 }, 'confirmed');
  });

  it('throws when the transaction fails on-chain', async () => {
    const { connection, provider } = setup({ InstructionError: [0, { Custom: 6001 }] });
    const signer = createPrivySigner(wallet.toBase58(), async () => provider, connection as unknown as Connection);
    await expect(signer.signAndSend([ix])).rejects.toBeInstanceOf(TxFailedError);
  });

  it('refuses an empty instruction list', async () => {
    const { connection, provider } = setup();
    await expect(createPrivySigner(wallet.toBase58(), async () => provider, connection as unknown as Connection).signAndSend([])).rejects.toThrow();
    expect(provider.request).not.toHaveBeenCalled();
  });
});
