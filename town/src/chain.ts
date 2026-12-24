import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const BINARY = fileURLToPath(new URL(`../townchain/target/release/townchain${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));

export interface RawAccount { lamports: number; owner: string; data: string }
export type Outcome =
  | { ok: true; units: number; inner: string[] } // the data of every call a program made, base64: events are among them
  | { ok: false; old: true }
  | { ok: false; old: false; reason: string; program: string | null; error: number | null };

type Raw = { ok: true; units: number; inner: string[] } | { ok: false; old?: boolean; err?: string; logs?: string[] };

export type Chain = ReturnType<typeof openChain>;

/** The chain program as a child of this process: it talks over its input and output only, and ends with the town. */
export function openChain(binary = BINARY) {
  if (!existsSync(binary)) throw new Error('The chain program is not built. Run: npm run build');
  const child = spawn(binary, { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting: { done: (value: never) => void; failed: (error: Error) => void }[] = [];
  let text = '';
  let gone: Error | null = null;

  const end = (why: string): void => {
    gone ??= new Error(why);
    for (const w of waiting.splice(0)) w.failed(gone);
  };
  child.on('error', (e) => end(`The chain program did not start: ${e.message}`));
  child.on('exit', () => end('The chain program has stopped'));
  child.stdin.on('error', () => {}); // told by 'exit'
  child.stdout.setEncoding('utf8').on('data', (part: string) => {
    text += part;
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n')) {
      const answer = JSON.parse(text.slice(0, i)) as { result: never } | { error: string };
      text = text.slice(i + 1);
      const w = waiting.shift();
      if (!w) return; // the program has ended, and all calls with it: its last answers can be read after that
      if ('error' in answer) w.failed(new Error(answer.error));
      else w.done(answer.result);
    }
  });

  const call = <T>(method: string, params: unknown[] = []): Promise<T> => new Promise<T>((done, failed) => {
    if (gone) return failed(gone);
    waiting.push({ done, failed });
    child.stdin.write(`${JSON.stringify({ method, params })}\n`);
  });

  return {
    setTime: (seconds: number) => call<null>('setTime', [seconds]),
    blockhash: () => call<string>('blockhash'),
    rent: (size: number) => call<number>('rent', [size]),
    /** Only while the town is founded. */
    set: (key: string, account: { lamports: number; data?: Buffer; owner: string; executable?: boolean }) =>
      call<null>('set', [key, account.lamports, (account.data ?? Buffer.alloc(0)).toString('base64'), account.owner, !!account.executable]),
    founded: () => call<null>('founded'),
    accounts: (keys: string[]) => call<(RawAccount | null)[]>('get', keys),
    async send(bytes: Buffer): Promise<Outcome> {
      const r = await call<Raw>('send', [bytes.toString('base64')]);
      if (r.ok) return r;
      if (r.old) return { ok: false, old: true };
      return { ok: false, old: false, reason: r.err ?? '', ...whoFailed(r.err ?? '', r.logs ?? []) };
    },
    stop(): void {
      gone ??= new Error('The town is closed');
      child.kill();
    },
  };
}

/** The innermost program that said no, with its own number. */
function whoFailed(reason: string, logs: string[]): { program: string | null; error: number | null } {
  const program = logs.map((l) => l.match(/^Program (\w+) failed/)?.[1]).find((p) => p) ?? null;
  const number = reason.match(/Custom\((\d+)\)/)?.[1];
  return { program, error: number === undefined ? null : Number(number) };
}
