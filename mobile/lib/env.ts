// Expo inlines EXPO_PUBLIC_* only when read as literal `process.env.EXPO_PUBLIC_X` member accesses.
export const DEVNET_RPC_URL = 'https://api.devnet.solana.com';

export type AppEnv = {
  privyAppId: string;
  privyClientId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  solanaRpcUrl: string;
};

const clean = (v: string | undefined): string => (v ?? '').trim();

export function readEnv(): AppEnv {
  return {
    privyAppId: clean(process.env.EXPO_PUBLIC_PRIVY_APP_ID),
    privyClientId: clean(process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID),
    supabaseUrl: clean(process.env.EXPO_PUBLIC_SUPABASE_URL).replace(/\/+$/, ''),
    supabaseAnonKey: clean(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
    solanaRpcUrl: clean(process.env.EXPO_PUBLIC_SOLANA_RPC_URL) || DEVNET_RPC_URL,
  };
}

export const env: AppEnv = readEnv();

export const isPrivyConfigured = (e: AppEnv = env): boolean => e.privyAppId.length > 0;
export const isSupabaseConfigured = (e: AppEnv = env): boolean => e.supabaseUrl.length > 0 && e.supabaseAnonKey.length > 0;
