import { collateralPda, fetchCollateral, usdcAta, type ProgramIds } from '@blockassist/sdk';
import { PublicKey, type Connection } from '@solana/web3.js';

type Reader = Pick<Connection, 'getAccountInfo' | 'getTokenAccountBalance'>;

// Token amounts come back from RPC as decimal strings; parsed straight to bigint, never a float.
export async function fetchUsdcBalance(connection: Reader, usdcMint: PublicKey, owner: string): Promise<bigint> {
  const ata = usdcAta(usdcMint, new PublicKey(owner));
  const info = await connection.getAccountInfo(ata);
  if (!info) return 0n;
  const bal = await connection.getTokenAccountBalance(ata);
  return BigInt(bal.value.amount);
}

export type CollateralSummary = { balance: bigint; locked: bigint; available: bigint };

export async function fetchCollateralSummary(connection: Connection, ids: ProgramIds, owner: string): Promise<CollateralSummary | null> {
  const c = await fetchCollateral(connection, ids, collateralPda(ids, new PublicKey(owner)));
  return c ? { balance: c.balance, locked: c.lockedAmount, available: c.available } : null;
}
