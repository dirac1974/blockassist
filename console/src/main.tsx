import './polyfills';
import { BlockAssistClient } from '@blockassist/sdk';
import { WalletAdapterNetwork } from '@solana/wallet-adapter-base';
import { LedgerWalletAdapter } from '@solana/wallet-adapter-ledger';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { Connection } from '@solana/web3.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@solana/wallet-adapter-react-ui/styles.css';
import './styles.css';
import { App } from './App';
import { makeSupabase } from './lib/backend';
import { DepsContext, type Deps } from './lib/deps';
import { readEnv } from './lib/env';

const env = readEnv(import.meta.env as Record<string, string | undefined>);
const connection = new Connection(env.cluster.rpcUrl, 'confirmed');
const deps: Deps = {
  env,
  connection,
  client: new BlockAssistClient(env.cluster, connection),
  supabase: env.supabaseUrl && env.supabaseAnonKey ? makeSupabase(env.supabaseUrl, env.supabaseAnonKey) : null,
};
const network = env.cluster.cluster === 'devnet' ? WalletAdapterNetwork.Devnet : undefined;
const wallets = [new PhantomWalletAdapter(), new SolflareWalletAdapter({ network }), new LedgerWalletAdapter()];

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DepsContext.Provider value={deps}>
      <ConnectionProvider endpoint={env.cluster.rpcUrl}>
        <WalletProvider wallets={wallets} autoConnect={false}>
          <WalletModalProvider>
            <App />
          </WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </DepsContext.Provider>
  </StrictMode>,
);
