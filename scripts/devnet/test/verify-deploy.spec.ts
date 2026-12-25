import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCALNET_ONLY, PUBLIC_GENESIS } from '../cluster-policy.js';

const scripts = join(dirname(fileURLToPath(import.meta.url)), '..');
const ABSENT = 'must not be deployed here';

// A cluster behind a loopback port, as a tunnel would show it: every account exists.
function cluster(genesis: string): Promise<Server> {
  const account = { data: ['', 'base64'], executable: false, lamports: 1, owner: '11111111111111111111111111111111', rentEpoch: 0, space: 0 };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const { id, method } = JSON.parse(body) as { id: string; method: string };
      const result = method === 'getGenesisHash' ? genesis : { context: { slot: 1 }, value: account };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

describe('verify-deploy.ts', () => {
  let server: Server;
  afterEach(() => server.close());

  async function verify(genesis: string): Promise<{ status: number | null; out: string }> {
    server = await cluster(genesis);
    const rpc = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const child = spawn(process.execPath, ['--import', 'tsx', 'verify-deploy.ts', '--rpc', rpc], { cwd: scripts });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (out += chunk.toString()));
    return new Promise((done) => child.on('close', (status) => done({ status, out })));
  }

  it.each(PUBLIC_GENESIS)('looks for rides and jury behind a loopback URL when the genesis hash is %s', async (genesis) => {
    const { status, out } = await verify(genesis);
    expect(status, out).not.toBe(0);
    for (const p of LOCALNET_ONLY)
      expect(out).toMatch(new RegExp(`${p} program \\w+ \\(must not be deployed here\\)\\s+FAIL {2}an account exists at this ID`));
  }, 60_000);

  it('allows both on a local validator', async () => {
    const { out } = await verify('LocalGenesis');
    expect(out).toContain('escrow program');
    expect(out).not.toContain(ABSENT);
  }, 60_000);
});
