import { PublicKey } from '@solana/web3.js';
import { collateralIdl, disputeIdl, escrowIdl, juryIdl, marketplaceIdl, registryIdl, ridesIdl } from './idl/raw.js';

export type Cluster = 'localnet' | 'devnet';

export interface ProgramIds {
  escrow: PublicKey;
  marketplace: PublicKey;
  collateral: PublicKey;
  dispute: PublicKey;
  registry: PublicKey;
  rides: PublicKey;
  jury: PublicKey;
}

export interface ClusterConfig {
  cluster: Cluster;
  rpcUrl: string;
  programIds: ProgramIds;
  // null on localnet: each validator run creates its own mint; read it with fetchUsdcMint().
  usdcMint: PublicKey | null;
}

// Program IDs are the IDLs' `address` (declare_id!). The programs hard-code each other's IDs, so all clusters share one set until ADV-F-014.
export const IDL_PROGRAM_IDS: ProgramIds = {
  escrow: new PublicKey(escrowIdl.address),
  marketplace: new PublicKey(marketplaceIdl.address),
  collateral: new PublicKey(collateralIdl.address),
  dispute: new PublicKey(disputeIdl.address),
  registry: new PublicKey(registryIdl.address),
  rides: new PublicKey(ridesIdl.address),
  jury: new PublicKey(juryIdl.address),
};

// Circle's devnet USDC (6 decimals, SPL Token program).
export const DEVNET_USDC_MINT = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');

export const CLUSTERS: Record<Cluster, ClusterConfig> = {
  localnet: { cluster: 'localnet', rpcUrl: 'http://127.0.0.1:8899', programIds: IDL_PROGRAM_IDS, usdcMint: null },
  devnet: {
    cluster: 'devnet',
    rpcUrl: 'https://api.devnet.solana.com',
    programIds: IDL_PROGRAM_IDS,
    usdcMint: DEVNET_USDC_MINT,
  },
};

export function clusterConfig(cluster: Cluster, overrides: Partial<Omit<ClusterConfig, 'cluster'>> = {}): ClusterConfig {
  return { ...CLUSTERS[cluster], ...overrides };
}
