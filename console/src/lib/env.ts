import { clusterConfig, type Cluster, type ClusterConfig } from '@blockassist/sdk';

export interface ConsoleEnv {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  cluster: ClusterConfig;
}

const CLUSTERS: readonly Cluster[] = ['localnet', 'devnet'];

export function readEnv(raw: Record<string, string | undefined>): ConsoleEnv {
  const name = (raw.VITE_CLUSTER || 'devnet') as Cluster;
  if (!CLUSTERS.includes(name)) throw new Error(`VITE_CLUSTER must be one of ${CLUSTERS.join(', ')}, got "${name}"`);
  const rpcUrl = raw.VITE_SOLANA_RPC_URL?.trim();
  return {
    supabaseUrl: raw.VITE_SUPABASE_URL?.trim() || null,
    supabaseAnonKey: raw.VITE_SUPABASE_ANON_KEY?.trim() || null,
    cluster: clusterConfig(name, rpcUrl ? { rpcUrl } : {}),
  };
}
