import type { Call, Calls, ErrorCode, Reply } from '../../../../town/protocol';

/** Why a question to the town got no usable answer. 'silent': nothing came back, so nobody knows if it arrived. */
export class TownError extends Error {
  constructor(public code: ErrorCode | 'silent') { super(`The town: ${code}`); }
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ json(): Promise<unknown> }>;
export interface Link {
  ask<C extends Call>(call: C, question: Calls[C]['ask'], options?: { patience?: number; stop?: AbortSignal }): Promise<Calls[C]['answer']>;
}

const PATIENCE = 8000;
/** The first `join` makes a chain, people and money, which a slow computer needs a while for. */
export const TO_FOUND_A_TOWN = 30_000;
/** To these there is always something to say. An empty answer is none. */
const NEVER_EMPTY: readonly Call[] = ['hello', 'join', 'accounts', 'history', 'blockhash', 'send', 'findDriver', 'news', 'skip'];
const KNOWN: readonly string[] = ['bad_request', 'no_town', 'not_ours', 'not_now', 'broken', 'full'] satisfies ErrorCode[];

/** Only this computer, whatever the page's address says. The town listens on 127.0.0.1 and answers to these two names. */
export const isThisComputer = (hostname: string): boolean => ['127.0.0.1', 'localhost'].includes(hostname);

export function createLink(url: string, fetch: Fetch): Link {
  if (!isThisComputer(new URL(url).hostname)) throw new Error('The town must be on this computer');
  return {
    async ask(call, question, { patience = PATIENCE, stop } = {}) {
      const late = new AbortController();
      const abort = (): void => late.abort();
      const timer = setTimeout(abort, patience);
      stop?.addEventListener('abort', abort);
      let reply: Reply<typeof call>;
      try {
        const response = await fetch(url, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ call, ask: question }), signal: late.signal,
        });
        reply = await response.json() as Reply<typeof call>;
      } catch {
        throw new TownError('silent');
      } finally {
        clearTimeout(timer);
        stop?.removeEventListener('abort', abort);
      }
      if (typeof reply !== 'object' || reply === null) throw new TownError('silent');
      if ('ok' in reply) {
        if ((reply.ok ?? null) === null && NEVER_EMPTY.includes(call)) throw new TownError('broken');
        return reply.ok;
      }
      const code = reply.error?.code;
      throw new TownError(KNOWN.includes(code) ? code : 'silent');
    },
  };
}
