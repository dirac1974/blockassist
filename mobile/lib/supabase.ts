import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env';

// The app never holds a Supabase session of its own: the JWT comes from the auth-exchange edge
// function (Privy access token in, short-lived Supabase JWT out) and is handed to every request
// and the realtime socket through `accessToken`. Until a user signs in the anon key is used.
let accessToken: string | null = null;

export function setSupabaseAccessToken(token: string | null): void {
  accessToken = token;
}
export const getSupabaseAccessToken = (): string | null => accessToken;

type Resolved = { data: null; error: null; count: null };
const RESOLVED: Resolved = { data: null, error: null, count: null };

// Offline stand-in when EXPO_PUBLIC_SUPABASE_URL / ANON_KEY are unset (tests, dev without a
// backend): every builder method chains, every await resolves to "no data", channels never fire.
// Callers treat "no data" as "use the on-chain / mock fallback".
export function createOfflineClient(): SupabaseClient {
  const chain: unknown = new Proxy(function noop() {}, {
    get(_t, prop) {
      if (prop === 'then') return (resolve: (v: Resolved) => unknown) => Promise.resolve(RESOLVED).then(resolve);
      if (prop === 'subscribe') return () => chain;
      if (prop === 'unsubscribe') return async () => 'ok';
      return chain;
    },
    apply() {
      return chain;
    },
  });
  return chain as SupabaseClient;
}

export const supabaseConfigured = isSupabaseConfigured();

export const supabase: SupabaseClient = supabaseConfigured
  ? createClient(env.supabaseUrl, env.supabaseAnonKey, {
      accessToken: async () => accessToken ?? env.supabaseAnonKey,
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : createOfflineClient();
