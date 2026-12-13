import { PrivyProvider, useEmbeddedSolanaWallet, usePrivy } from '@privy-io/expo';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { linkWallet, SupabaseSession, type FetchLike } from '../services/auth-session';
import type { DataDeps } from '../services/marketplace-data';
import { OrderActions } from '../services/order-actions';
import { createPrivySigner, type SolanaProviderLike } from '../services/wallet-signer';
import { env, isPrivyConfigured } from './env';
import { getClient, getConnection } from './solana';
import { setSupabaseAccessToken, supabase, supabaseConfigured } from './supabase';

export type BackendState = 'offline' | 'signed-out' | 'connecting' | 'ready' | 'error';

export type Session = {
  privyConfigured: boolean;
  ready: boolean;
  signedIn: boolean;
  email: string | null;
  walletAddress: string | null;
  walletStatus: string;
  profileId: string | null;
  backend: BackendState;
  walletLinked: boolean;
  error: string | null;
  actions: OrderActions | null;
  data: DataDeps;
  signOut(): Promise<void>;
  retryBackend(): void;
};

const dataDeps = (backendReady: boolean): DataDeps => ({
  db: supabase,
  useDb: supabaseConfigured && backendReady,
  connection: getConnection(),
  ids: getClient().ids,
});

const OFFLINE: Session = {
  privyConfigured: false,
  ready: true,
  signedIn: false,
  email: null,
  walletAddress: null,
  walletStatus: 'not-configured',
  profileId: null,
  backend: 'offline',
  walletLinked: false,
  error: null,
  actions: null,
  data: dataDeps(false),
  signOut: async () => undefined,
  retryBackend: () => undefined,
};

const SessionContext = createContext<Session>(OFFLINE);

export const useSession = (): Session => useContext(SessionContext);

const REFRESH_MS = 5 * 60_000;

function PrivySessionProvider({ children }: { children: ReactNode }): JSX.Element {
  const { user, isReady, logout, getAccessToken } = usePrivy();
  const solana = useEmbeddedSolanaWallet();
  const wallet = solana.wallets?.[0];
  const [backend, setBackend] = useState<BackendState>(supabaseConfigured ? 'signed-out' : 'offline');
  const [profileId, setProfileId] = useState<string | null>(null);
  const [walletLinked, setWalletLinked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const exchange = useRef(
    new SupabaseSession({
      fetch: fetch as unknown as FetchLike,
      supabaseUrl: env.supabaseUrl,
      anonKey: env.supabaseAnonKey,
      getPrivyToken: getAccessToken,
    }),
  );

  // Embedded Solana wallet: created on login by Privy; create here if an older account has none.
  const creating = useRef(false);
  useEffect(() => {
    if (user && solana.status === 'not-created' && solana.create && !creating.current) {
      creating.current = true;
      solana
        .create()
        .catch((e: unknown) => setError(`wallet: ${String(e)}`))
        .finally(() => {
          creating.current = false;
        });
    }
  }, [user, solana]);

  // Privy session -> Supabase JWT, refreshed before expiry.
  useEffect(() => {
    if (!user) {
      exchange.current.clear();
      setSupabaseAccessToken(null);
      setProfileId(null);
      setWalletLinked(false);
      setBackend(supabaseConfigured ? 'signed-out' : 'offline');
      return;
    }
    if (!supabaseConfigured) return;
    let cancelled = false;
    const run = async (): Promise<void> => {
      try {
        const s = await exchange.current.ensure();
        if (cancelled) return;
        setSupabaseAccessToken(s.accessToken);
        setProfileId(s.profileId);
        setBackend('ready');
      } catch (e) {
        if (!cancelled) {
          setBackend('error');
          setError(`backend sign-in: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    };
    setBackend('connecting');
    void run();
    const timer = setInterval(() => void run(), REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user, attempt]);

  // Wallet -> profile link (link-wallet function), once per wallet. Orders show up in the mirror only
  // for linked wallets.
  useEffect(() => {
    if (backend !== 'ready' || !wallet || walletLinked) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('wallets').select('address').eq('address', wallet.address).maybeSingle();
      if (!data) {
        const session = await exchange.current.ensure();
        const provider = await wallet.getProvider();
        await linkWallet(
          { fetch: fetch as unknown as FetchLike, supabaseUrl: env.supabaseUrl, anonKey: env.supabaseAnonKey, supabaseToken: session.accessToken },
          wallet.address,
          async (message) => (await provider.request({ method: 'signMessage', params: { message } })).signature,
        );
      }
      if (!cancelled) setWalletLinked(true);
    })().catch((e: unknown) => !cancelled && setError(`wallet link: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      cancelled = true;
    };
  }, [backend, wallet, walletLinked]);

  const actions = useMemo(() => {
    if (!wallet) return null;
    const signer = createPrivySigner(
      wallet.address,
      () => wallet.getProvider() as unknown as Promise<SolanaProviderLike>,
      getConnection(),
    );
    return new OrderActions(getClient(), signer);
  }, [wallet]);

  const signOut = useCallback(async () => {
    await logout();
    exchange.current.clear();
    setSupabaseAccessToken(null);
  }, [logout]);

  const data = useMemo(() => dataDeps(backend === 'ready'), [backend]);
  const emailAccount = user?.linked_accounts.find((a) => a.type === 'email') as { address?: string } | undefined;

  const value: Session = {
    privyConfigured: true,
    ready: isReady,
    signedIn: !!user,
    email: emailAccount?.address ?? null,
    walletAddress: wallet?.address ?? null,
    walletStatus: solana.status,
    profileId,
    backend,
    walletLinked,
    error,
    actions,
    data,
    signOut,
    retryBackend: () => {
      setError(null);
      setAttempt((n) => n + 1);
    },
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// Without EXPO_PUBLIC_PRIVY_APP_ID the app still runs (browse via chain reads, no signing).
export function SessionProvider({ children }: { children: ReactNode }): JSX.Element {
  if (!isPrivyConfigured()) return <SessionContext.Provider value={OFFLINE}>{children}</SessionContext.Provider>;
  return (
    <PrivyProvider
      appId={env.privyAppId}
      clientId={env.privyClientId || undefined}
      config={{ embedded: { solana: { createOnLogin: 'user-without-wallets' } } }}
    >
      <PrivySessionProvider>{children}</PrivySessionProvider>
    </PrivyProvider>
  );
}
