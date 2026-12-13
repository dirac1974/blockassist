import { describe, expect, it } from 'vitest';
import { DEVNET_RPC_URL, isPrivyConfigured, isSupabaseConfigured, readEnv } from '../env';
import { createOfflineClient, getSupabaseAccessToken, setSupabaseAccessToken, supabase, supabaseConfigured } from '../supabase';

describe('env', () => {
  it('defaults to devnet RPC and reports missing Privy / Supabase config', () => {
    const e = readEnv();
    expect(e.solanaRpcUrl).toBe(process.env.EXPO_PUBLIC_SOLANA_RPC_URL || DEVNET_RPC_URL);
    expect(isPrivyConfigured({ ...e, privyAppId: '' })).toBe(false);
    expect(isPrivyConfigured({ ...e, privyAppId: 'app' })).toBe(true);
    expect(isSupabaseConfigured({ ...e, supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: '' })).toBe(false);
    expect(isSupabaseConfigured({ ...e, supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'k' })).toBe(true);
  });
});

describe('offline Supabase client (no env)', () => {
  it('is what the app gets without env, and every query resolves to no data', async () => {
    expect(supabaseConfigured).toBe(false);
    const r = await supabase.from('orders').select('*').eq('state', 'open').order('x').limit(1);
    expect(r).toMatchObject({ data: null, error: null });
    expect(await createOfflineClient().from('listings').select('a').maybeSingle()).toMatchObject({ data: null });
    const ch = supabase.channel('x').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => undefined).subscribe();
    expect(ch).toBeTruthy();
    expect((await supabase.storage.from('evidence').upload('p', new ArrayBuffer(1))).error).toBeNull();
  });
  it('holds the exchanged access token', () => {
    setSupabaseAccessToken('jwt');
    expect(getSupabaseAccessToken()).toBe('jwt');
    setSupabaseAccessToken(null);
  });
});
