import { PublicKey, Transaction, type Connection, type TransactionInstruction } from '@solana/web3.js';

// The slice of Privy's embedded Solana provider this app uses (PrivyEmbeddedSolanaWalletProvider).
export type SolanaProviderLike = {
  request(req: {
    method: 'signAndSendTransaction';
    params: { transaction: Transaction; connection: Connection };
  }): Promise<{ signature: string }>;
};

export type TxSigner = {
  publicKey: PublicKey;
  signAndSend(instructions: TransactionInstruction[]): Promise<string>;
};

export class TxFailedError extends Error {
  constructor(
    readonly signature: string,
    readonly detail: unknown,
  ) {
    super(`transaction ${signature} failed: ${JSON.stringify(detail)}`);
  }
}

// One transaction per flow: fee payer = the signed-in wallet, fresh blockhash, signed and sent by the
// Privy wallet, then confirmed against the same blockhash window.
export function createPrivySigner(
  address: string,
  getProvider: () => Promise<SolanaProviderLike>,
  connection: Connection,
): TxSigner {
  const publicKey = new PublicKey(address);
  return {
    publicKey,
    async signAndSend(instructions) {
      if (instructions.length === 0) throw new Error('nothing to send');
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
      const transaction = new Transaction({ feePayer: publicKey, blockhash, lastValidBlockHeight }).add(...instructions);
      const provider = await getProvider();
      const { signature } = await provider.request({
        method: 'signAndSendTransaction',
        params: { transaction, connection },
      });
      const res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
      if (res.value.err) throw new TxFailedError(signature, res.value.err);
      return signature;
    },
  };
}
