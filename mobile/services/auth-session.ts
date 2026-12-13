import { base58Encode, base64ToBytes, bytesToBase64 } from '../lib/base58';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export type ExchangedSession = { accessToken: string; profileId: string; expiresAt: number };

export class AuthExchangeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Deps = { fetch: FetchLike; supabaseUrl: string; anonKey: string };

async function postFunction(deps: Deps, name: string, body: unknown, bearer: string): Promise<Record<string, unknown>> {
  const res = await deps.fetch(`${deps.supabaseUrl}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: deps.anonKey, authorization: `Bearer ${bearer}` },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new AuthExchangeError(res.status, typeof data.error === 'string' ? data.error : `${name} failed (${res.status})`);
  return data;
}

// Privy access token -> short-lived Supabase JWT (backend auth-exchange function). Cached until a
// minute before expiry; a new Privy token is fetched for every exchange (Privy refreshes it).
export class SupabaseSession {
  private current: ExchangedSession | null = null;
  private inflight: Promise<ExchangedSession> | null = null;

  constructor(
    private readonly deps: Deps & { getPrivyToken: () => Promise<string | null>; now?: () => number },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  get session(): ExchangedSession | null {
    return this.current;
  }

  clear(): void {
    this.current = null;
  }

  async ensure(): Promise<ExchangedSession> {
    if (this.current && this.current.expiresAt - 60_000 > this.now()) return this.current;
    if (!this.inflight) {
      this.inflight = this.exchange().finally(() => {
        this.inflight = null;
      });
    }
    return this.inflight;
  }

  private async exchange(): Promise<ExchangedSession> {
    const privyToken = await this.deps.getPrivyToken();
    if (!privyToken) throw new AuthExchangeError(401, 'not signed in to Privy');
    const data = await postFunction(this.deps, 'auth-exchange', {}, privyToken);
    const accessToken = data.access_token;
    const profileId = data.profile_id;
    const expiresAt = data.expires_at;
    if (typeof accessToken !== 'string' || typeof profileId !== 'string' || typeof expiresAt !== 'number') {
      throw new AuthExchangeError(502, 'auth-exchange returned an unexpected body');
    }
    this.current = { accessToken, profileId, expiresAt: expiresAt * 1000 };
    return this.current;
  }
}

// Proves wallet ownership to the backend (link-wallet function): challenge, signMessage with the
// Privy wallet, verify. Privy's Solana signMessage takes the message bytes as base64 and returns a
// base64 signature; link-wallet wants base58.
export async function linkWallet(
  deps: Deps & { supabaseToken: string },
  address: string,
  signMessage: (messageBase64: string) => Promise<string>,
): Promise<void> {
  const challenge = await postFunction(deps, 'link-wallet', { action: 'challenge', address }, deps.supabaseToken);
  if (typeof challenge.message !== 'string') throw new AuthExchangeError(502, 'link-wallet returned no message');
  const signatureB64 = await signMessage(bytesToBase64(new TextEncoder().encode(challenge.message)));
  const signature = base58Encode(base64ToBytes(signatureB64));
  await postFunction(deps, 'link-wallet', { action: 'verify', address, signature }, deps.supabaseToken);
}
