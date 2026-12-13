import { BlockAssistClient, clusterConfig } from '@blockassist/sdk';
import { Connection } from '@solana/web3.js';
import { env } from './env';

let connection: Connection | null = null;
let client: BlockAssistClient | null = null;

export function getConnection(): Connection {
  if (!connection) connection = new Connection(env.solanaRpcUrl, 'confirmed');
  return connection;
}

// Devnet program IDs + Circle devnet USDC from the SDK, RPC from EXPO_PUBLIC_SOLANA_RPC_URL.
export function getClient(): BlockAssistClient {
  if (!client) client = new BlockAssistClient(clusterConfig('devnet', { rpcUrl: env.solanaRpcUrl }), getConnection());
  return client;
}

export const explorerTxUrl = (signature: string): string =>
  `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
export const explorerAddressUrl = (address: string): string =>
  `https://explorer.solana.com/address/${address}?cluster=devnet`;
