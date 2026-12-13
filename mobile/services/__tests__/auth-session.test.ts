import { describe, expect, it, vi } from 'vitest';
import { base58Encode } from '../../lib/base58';
import { AuthExchangeError, SupabaseSession, linkWallet, type FetchLike } from '../auth-session';

const URL = 'https://proj.supabase.co';
const ANON = 'anon-key';

function fakeFetch(handler: (url: string, body: Record<string, unknown>, headers: Record<string, string>) => { status: number; body: unknown }) {
  const calls: Array<{ url: string; body: Record<string, unknown>; headers: Record<string, string> }> = [];
  const fetch: FetchLike = vi.fn(async (url, init) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ url, body, headers: init.headers });
    const r = handler(url, body, init.headers);
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
  return { fetch, calls };
}

describe('SupabaseSession (auth-exchange)', () => {
  it('sends the Privy token as bearer + anon apikey and caches the Supabase JWT until a minute before expiry', async () => {
    let now = 1_000_000_000_000;
    const { fetch, calls } = fakeFetch(() => ({
      status: 200,
      body: { access_token: `jwt${calls.length}`, profile_id: 'p-1', expires_at: now / 1000 + 3600, token_type: 'bearer' },
    }));
    const getPrivyToken = vi.fn(async () => 'privy-token');
    const s = new SupabaseSession({ fetch, supabaseUrl: URL, anonKey: ANON, getPrivyToken, now: () => now });

    const first = await s.ensure();
    expect(first).toEqual({ accessToken: 'jwt1', profileId: 'p-1', expiresAt: now + 3_600_000 });
    expect(calls[0].url).toBe(`${URL}/functions/v1/auth-exchange`);
    expect(calls[0].headers).toMatchObject({ apikey: ANON, authorization: 'Bearer privy-token' });

    expect(await s.ensure()).toBe(first);
    expect(calls).toHaveLength(1);
    now += 3_600_000 - 59_000;
    expect((await s.ensure()).accessToken).toBe('jwt2');
  });

  it('shares one in-flight exchange between concurrent callers', async () => {
    const { fetch, calls } = fakeFetch(() => ({ status: 200, body: { access_token: 'a', profile_id: 'p', expires_at: 4_000_000_000 } }));
    const s = new SupabaseSession({ fetch, supabaseUrl: URL, anonKey: ANON, getPrivyToken: async () => 't' });
    await Promise.all([s.ensure(), s.ensure(), s.ensure()]);
    expect(calls).toHaveLength(1);
  });

  it('surfaces the function error and status; needs a Privy session', async () => {
    const { fetch } = fakeFetch(() => ({ status: 401, body: { error: 'token expired' } }));
    const s = new SupabaseSession({ fetch, supabaseUrl: URL, anonKey: ANON, getPrivyToken: async () => 't' });
    await expect(s.ensure()).rejects.toMatchObject({ status: 401, message: 'token expired' });
    const none = new SupabaseSession({ fetch, supabaseUrl: URL, anonKey: ANON, getPrivyToken: async () => null });
    await expect(none.ensure()).rejects.toBeInstanceOf(AuthExchangeError);
  });
});

describe('linkWallet', () => {
  it('challenge -> Privy signMessage(base64 message) -> verify(base58 signature)', async () => {
    const message = 'blockassist.app wants you to link this Solana wallet…';
    const { fetch, calls } = fakeFetch((_u, body) =>
      body.action === 'challenge' ? { status: 200, body: { message, expires_at: 'x' } } : { status: 200, body: { linked: true } },
    );
    const sig = Uint8Array.from({ length: 64 }, (_, i) => i);
    const signMessage = vi.fn(async (_b64: string) => Buffer.from(sig).toString('base64'));
    await linkWallet({ fetch, supabaseUrl: URL, anonKey: ANON, supabaseToken: 'sb-jwt' }, 'WALLET', signMessage);
    expect(signMessage).toHaveBeenCalledWith(Buffer.from(message, 'utf8').toString('base64'));
    expect(calls.map((c) => c.body)).toEqual([
      { action: 'challenge', address: 'WALLET' },
      { action: 'verify', address: 'WALLET', signature: base58Encode(sig) },
    ]);
    expect(calls.every((c) => c.url === `${URL}/functions/v1/link-wallet` && c.headers.authorization === 'Bearer sb-jwt')).toBe(true);
  });

  it('reports a wallet already linked elsewhere', async () => {
    const { fetch } = fakeFetch((_u, body) =>
      body.action === 'challenge' ? { status: 200, body: { message: 'm' } } : { status: 409, body: { error: 'wallet linked to another account' } },
    );
    await expect(linkWallet({ fetch, supabaseUrl: URL, anonKey: ANON, supabaseToken: 't' }, 'W', async () => 'AAAA')).rejects.toMatchObject({
      status: 409,
    });
  });
});
